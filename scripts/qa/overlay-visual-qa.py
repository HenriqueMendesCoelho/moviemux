"""Actual Chromium overlay acceptance using only the synthetic localhost API."""
from __future__ import annotations
import json
import os
from pathlib import Path
import secrets
import subprocess
import time
from urllib.parse import urlparse
import urllib.request
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "qa-artifacts" / "overlays"
OUT.mkdir(parents=True, exist_ok=True)
ORIGIN = "http://127.0.0.1:3100"
API = "http://127.0.0.1:3101"
COLLECTION = "11111111-1111-4111-8111-111111111111"
ENTRY = "00000000-0000-4000-8000-000000000100"
HOME = f"/movies/collections/{COLLECTION}"
DETAIL = f"{HOME}/films/{ENTRY}"
LOCALE = "pt-BR"
labels = {key: json.loads((ROOT / "i18n" / "locales" / LOCALE / f"{key}.json").read_text())
          for key in ("rankings", "ranking-detail", "ranking-own-rating", "library", "components")}
env = {**os.environ, "HOST": "127.0.0.1", "PORT": "3100", "QA_API_PORT": "3101",
       "QA_MOVIE_COUNT": "35", "NUXT_API_UPSTREAM": API, "NUXT_SOCKET_UPSTREAM": "",
       "NUXT_TRUSTED_ORIGINS": ORIGIN, "NUXT_PUBLIC_TURNSTILE_ENABLED": "false",
       "NUXT_PUBLIC_LEGACY_FILM_HANDOFF_ENABLED": "true", "NUXT_PUBLIC_RANKING_TMDB_PICKER_ENABLED": "true",
       "NUXT_PUBLIC_TMDB_IMAGE_BASE": API + "/t/p", "NUXT_APP_SECRET": secrets.token_urlsafe(48),
       "NUXT_SESSION_COOKIE_SECURE": "false", "NODE_ENV": "production"}
logs = [open(OUT / "fixture.log", "w"), open(OUT / "app.log", "w")]
processes = [subprocess.Popen(["node", "scripts/qa/collections-mock-api.ts"], cwd=ROOT, env=env, stdout=logs[0], stderr=subprocess.STDOUT),
             subprocess.Popen(["node", ".output/server/index.mjs"], cwd=ROOT, env=env, stdout=logs[1], stderr=subprocess.STDOUT)]
report = []

def wait_server():
    for _ in range(150):
        try:
            with urllib.request.urlopen(ORIGIN, timeout=1) as response:
                if response.status == 200:
                    return
        except Exception:
            time.sleep(.2)
    raise RuntimeError("Synthetic localhost server did not start")

def block_external(route):
    url = urlparse(route.request.url)
    if url.scheme in ("data", "blob", "about") or (url.hostname == "127.0.0.1" and url.port in (3100, 3101)):
        route.continue_()
    elif url.hostname == "fonts.googleapis.com":
        route.fulfill(status=200, content_type="text/css", body="")
    else:
        route.abort()

def settle(page):
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(250)

def properties(locator, pseudo=None):
    return locator.evaluate("""(el, pseudo) => {
      const s = getComputedStyle(el,pseudo || null), fg = getComputedStyle(el);
      const rgba = color => color.match(/[\\d.]+/g).map(Number);
      const bg = rgba(s.backgroundColor), text = rgba(fg.color);
      const alpha = bg[3] ?? 1;
      const lum = rgb => rgb.slice(0,3).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
        .reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
      const ratio = b => {const a=lum(text), l=lum(b);return (Math.max(a,l)+.05)/(Math.min(a,l)+.05)};
      const contrast = Math.min(...[0,255].map(base=>ratio(bg.slice(0,3).map(x=>x*alpha+base*(1-alpha)))));
      const rect = el.getBoundingClientRect();
      return {alpha, contrast, color:fg.color, background:s.backgroundColor, blur:s.backdropFilter,
        webkit:s.getPropertyValue('-webkit-backdrop-filter'), opacity:fg.opacity,
        left:rect.left,right:rect.right,top:rect.top,bottom:rect.bottom,width:rect.width,height:rect.height,
        viewportWidth:window.innerWidth,viewportHeight:window.innerHeight};
    }""", pseudo)

def glass(page, locator, theme, width, suffix, pseudo=None, minimum=.70, maximum=.95, contrast=True):
    expect(locator).to_be_visible()
    settle(page)
    result = properties(locator,pseudo)
    assert minimum < result["alpha"] < maximum, (suffix, result)
    assert "blur(" in (result["blur"] + result["webkit"]), (suffix, result)
    assert result["opacity"] == "1", (suffix, result)
    assert result["left"] >= -2 and result["right"] <= result["viewportWidth"]+2, (suffix, result)
    if contrast:
        assert result["contrast"] >= 4.5, (suffix, result)
    page.screenshot(path=str(OUT / f"{theme}-{width}-{suffix}.png"))
    report.append({"theme":theme,"width":width,"surface":suffix,**result})

def close(page, dialog):
    dialog.get_by_role("button", name=labels["components"]["closeDialog"], exact=True).click()
    expect(dialog).not_to_be_visible()

def detail_geo(page):
    return page.evaluate("""() => Object.fromEntries(['.mm-modal-header','.mm-summary-stage','.mm-movie-summary'].map(s=>{
      const e=document.querySelector('dialog.mm-summary-dialog '+s), r=e.getBoundingClientRect();
      return [s,[Math.round(r.top),Math.round(r.height),Math.round(r.width),e.scrollTop]];
    }))""")

try:
    wait_server()
    with sync_playwright() as playwright:
        browser=playwright.chromium.launch()
        for index,(theme,width) in enumerate((("dark",1440),("dark",390),("light",1440),("light",390))):
            context=browser.new_context(viewport={"width":width,"height":900 if width==1440 else 844},
                color_scheme=theme, service_workers="block", reduced_motion="reduce")
            context.route("**/*",block_external)
            context.add_cookies([{"name":"moviemux-language","value":LOCALE,"url":ORIGIN},
                                 {"name":"theme","value":theme,"url":ORIGIN}])
            log=context.request.post(ORIGIN+"/api/login",headers={"Origin":ORIGIN,"Content-Type":"application/json"},
                data={"email":"demo@moviemux.test","password":"fictional-test-only"})
            assert log.ok
            page=context.new_page()
            page.set_default_timeout(15000)
            page_errors=[]
            page.on("pageerror",lambda error:page_errors.append(str(error)))
            requests=[]
            page.on("request",lambda request:requests.append((request.method,urlparse(request.url).path)))
            print(f"Overlay QA {theme}/{width}",flush=True)
            try:
                # Create/invitation modals and a real nested select, without submitting.
                page.goto(ORIGIN+"/movies/collections",wait_until="domcontentloaded")
                expect(page.locator(".mm-ranking-card").first).to_be_visible()
                create=page.locator(".mm-ranking-actions").get_by_role("button",name=labels["rankings"]["create"])
                create.click()
                dialog=page.locator("dialog.mm-modal[open]")
                glass(page,dialog,theme,width,"collection-create")
                select=dialog.locator(".mm-select-trigger").first
                select.click()
                glass(page,dialog.locator(".mm-select-panel"),theme,width,"modal-select",minimum=.80)
                dialog.locator(".mm-select-panel [role=option]").first.press("Escape")
                expect(dialog.locator(".mm-select-panel")).not_to_be_visible()
                expect(select).to_be_focused()
                close(page,dialog)
                expect(create).to_be_focused()
                page.locator(".mm-ranking-actions button").first.click()
                dialog=page.locator("dialog.mm-modal[open]")
                glass(page,dialog,theme,width,"invites")
                close(page,dialog)

                # Collection switcher, select, multiselect, context menu, tooltip and FAB.
                page.goto(ORIGIN+HOME,wait_until="domcontentloaded")
                expect(page.locator(".mm-poster-grid .mm-poster-card").first).to_be_visible()
                page.locator(".mm-switcher").click()
                dialog=page.locator("dialog.mm-modal[open]")
                glass(page,dialog,theme,width,"switch-collection")
                close(page,dialog)
                page.locator(".mm-browse-toolbar .mm-select-trigger").first.click()
                glass(page,page.locator(".mm-select-panel"),theme,width,"select",minimum=.80)
                page.keyboard.press("Escape")
                page.locator(".mm-browse-toolbar .mm-multiselect-trigger").first.click()
                glass(page,page.locator(".mm-multiselect-panel"),theme,width,"multiselect",minimum=.80)
                page.keyboard.press("Escape")
                card=page.locator(".mm-poster-grid .mm-poster-card").first
                card.locator(".mm-context-trigger").click()
                glass(page,page.locator(".mm-context-options"),theme,width,"context-menu",minimum=.80)
                page.keyboard.press("Escape")
                card.locator(".mm-rating-info").click()
                glass(page,card.locator(".mm-rating-tooltip"),theme,width,"rating-tooltip",minimum=.80)
                page.keyboard.press("Escape")
                # Contextual quick actions intentionally render only after scrolling.
                # Load the remaining fixture films so desktop has enough scroll range.
                page.locator(".mm-load-more").scroll_into_view_if_needed()
                expect(page.locator(".mm-poster-grid .mm-poster-card")).to_have_count(35, timeout=15000)
                page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")
                fab=page.locator(".mm-fab-trigger")
                expect(fab).to_be_visible()
                fab.click()
                expect(fab).to_have_attribute("aria-expanded","true")
                panel=page.locator(".mm-fab-panel")
                glass(page,panel,theme,width,"quick-actions",pseudo="::before",minimum=.70)
                page.keyboard.press("Escape")
                expect(panel).not_to_be_visible()
                expect(fab).to_have_attribute("aria-expanded","false")
                expect(fab).to_be_focused()

                # Explicit destructive confirmation, never confirm or send a command.
                page.goto(ORIGIN+HOME+"/settings",wait_until="domcontentloaded")
                expect(page.locator("#collection-name")).to_be_visible()
                page.locator(".mm-archive-zone > button").click()
                dialog=page.locator("dialog.mm-modal[open]")
                glass(page,dialog,theme,width,"dense-confirm",minimum=.88)
                dialog.get_by_role("button",name=labels["rankings"]["stay"],exact=True).click()
                expect(dialog).not_to_be_visible()

                # Own rating editor, without persisting a change.
                page.goto(ORIGIN+DETAIL,wait_until="domcontentloaded")
                edit=page.locator(".mm-own-rating").get_by_role("button",name=labels["ranking-own-rating"]["edit"],exact=True)
                expect(edit).to_be_enabled()
                edit.click()
                dialog=page.locator("dialog.mm-modal[open]")
                glass(page,dialog,theme,width,"rating-editor")
                dialog.get_by_role("button",name=labels["ranking-own-rating"]["cancel"],exact=True).click()
                expect(dialog).not_to_be_visible()

                # Stable anchored Discover popup and a synthetic eligible list action.
                movie=104+index
                page.goto(ORIGIN+f"/movie/discover?movie={movie}",wait_until="domcontentloaded")
                summary=page.locator("dialog.mm-summary-dialog[open]")
                expect(summary.locator(".mm-movie-summary")).to_be_visible()
                expect(summary.locator(".mm-film-cast")).to_be_visible()
                glass(page,summary,theme,width,"discover-summary")
                trigger=summary.locator(".mm-popup-disclosure-trigger")
                before=detail_geo(page)
                metadata_before=len([r for r in requests if r[1].endswith(f"/{movie}/summary")])
                trigger.click()
                popup=summary.locator(".mm-disclosure-popup")
                expect(popup.locator(".mm-watchlist-menu button").first).to_be_enabled()
                glass(page,popup,theme,width,"discover-watchlists",minimum=.80)
                opened=detail_geo(page)
                assert opened==before,(before,opened)
                popup.locator(".mm-watchlist-menu button").first.focus()
                page.keyboard.press("Escape")
                expect(popup).not_to_be_visible()
                expect(summary).to_be_visible()
                expect(trigger).to_be_focused()
                assert detail_geo(page)==before
                trigger.click()
                choice=popup.locator(".mm-watchlist-menu button").first
                choice.click()
                expect(popup).to_be_visible()
                expect(choice).to_be_disabled()
                expect(choice).to_contain_text("✓")
                expect(summary).to_be_visible()
                page.keyboard.press("Escape")
                expect(popup).not_to_be_visible()
                expect(summary).to_be_visible()
                expect(trigger).to_be_focused()
                assert detail_geo(page)==before
                assert len([r for r in requests if r[1].endswith(f"/{movie}/summary")])==metadata_before
                report.append({"theme":theme,"width":width,"surface":"discover-stability",
                               "before":before,"open":opened,"after":detail_geo(page),"metadataRequests":metadata_before})
                # Nested top-layer cast dialog retains the approved glass.
                summary.locator(".mm-cast-full").click()
                cast=page.locator("dialog.mm-cast-dialog[open]")
                expect(cast.locator(".mm-cast-heading").first).to_be_visible()
                expect(cast.locator(".mm-cast-content")).to_have_attribute("aria-busy","false")
                glass(page,cast,theme,width,"cast-dialog")
                close(page,cast)
                expect(summary).to_be_visible()
                close(page,summary)

                # Watchlist create/rename and information popups.
                page.goto(ORIGIN+"/movie/watchlist",wait_until="domcontentloaded")
                expect(page.locator(".mm-list-card").first).to_be_visible()
                settle(page)
                page.get_by_role("button",name=labels["library"]["createListAction"],exact=True).click()
                dialog=page.locator("dialog.mm-modal[open]")
                glass(page,dialog,theme,width,"watchlist-create")
                close(page,dialog)
                page.goto(ORIGIN+"/movie/watchlist/list-1",wait_until="domcontentloaded")
                expect(page.locator(".mm-rename-trigger")).to_be_enabled()
                settle(page)
                page.locator(".mm-rename-trigger").click()
                dialog=page.locator("dialog.mm-modal[open]")
                glass(page,dialog,theme,width,"watchlist-rename")
                close(page,dialog)
                page.locator(".mm-list-info summary").click()
                glass(page,page.locator(".mm-list-info dl"),theme,width,"watchlist-info",minimum=.80)
                page.keyboard.press("Escape")

                # Frontend notification is synthetic, no network or mutation.
                page.evaluate("window.dispatchEvent(new CustomEvent('moviemux:notification',{detail:{message:'Mensagem de demonstração',kind:'success',timeout:20000}}))")
                glass(page,page.locator(".mm-notice").last,theme,width,"notice",minimum=.80)
                # Search suggestions' approved isolated layer.
                page.goto(ORIGIN+HOME,wait_until="domcontentloaded")
                expect(page.locator("#collection-search")).to_be_visible()
                page.locator("#collection-search").fill("Além")
                suggestions=page.locator(".mm-search-suggestions-glass")
                expect(suggestions).to_be_visible()
                glass(page,suggestions,theme,width,"search-suggestions",pseudo="::before")
                page.keyboard.press("Escape")

                # Real forced colors accessibility fallback, without screenshot-only assumptions.
                page.emulate_media(forced_colors="active")
                assert page.evaluate("matchMedia('(forced-colors: active)').matches")
                page.locator(".mm-switcher").click()
                dialog=page.locator("dialog.mm-modal[open]")
                expect(dialog).to_be_visible()
                settle(page)
                result=properties(dialog)
                assert result["alpha"]==1 and result["blur"] in ("none",""),result
                report.append({"theme":theme,"width":width,"surface":"forced-colors",**result})
                close(page,dialog)
                page.locator(".mm-browse-toolbar .mm-select-trigger").first.click()
                forced_panel=page.locator(".mm-select-panel")
                expect(forced_panel).to_be_visible()
                settle(page)
                forced_properties=properties(forced_panel)
                assert forced_properties["alpha"]==1 and forced_properties["blur"] in ("none",""),forced_properties
                report.append({"theme":theme,"width":width,"surface":"forced-colors-select",**forced_properties})
                page.keyboard.press("Escape")
                assert not page_errors,page_errors
            except Exception:
                page.screenshot(path=str(OUT/f"{theme}-{width}-failure.png"),full_page=True)
                raise
            finally:
                context.close()
        browser.close()
finally:
    (OUT/"report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2))
    for process in reversed(processes):
        process.terminate()
        process.wait(timeout=10)
    for log in logs:
        log.close()
