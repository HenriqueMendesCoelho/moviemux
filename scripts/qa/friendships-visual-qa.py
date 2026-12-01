"""Actual Chromium private friendship lifecycle and recommendation recipient QA, fictional loopback only."""
import json
import os
from pathlib import Path
import secrets
import subprocess
import time
import urllib.request
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(os.environ.get("QA_FRIENDSHIPS_OUT", ROOT / "qa-artifacts" / "friendships"))
OUT.mkdir(parents=True, exist_ok=True)
PORT = int(os.environ.get("QA_FRIENDSHIPS_APP_PORT", "3220"))
ORIGIN = f"http://127.0.0.1:{PORT}"
API = f"http://127.0.0.1:{PORT+1}"
RANK = "11111111-1111-4111-8111-111111111111"
FILM = f"/movies/collections/{RANK}/films/00000000-0000-4000-8000-000000000100"
env = {
    **os.environ,
    "HOST":"127.0.0.1", "PORT":str(PORT), "QA_API_PORT":str(PORT+1),
    "QA_FRIENDSHIPS":"true", "QA_RECOMMENDATIONS":"true", "QA_MOVIE_COUNT":"14",
    "NUXT_API_UPSTREAM":API, "NUXT_SOCKET_UPSTREAM":"",
    "NUXT_PUBLIC_RECOMMENDATION_REALTIME_ENABLED":"false",
    "NUXT_TRUSTED_ORIGINS":ORIGIN, "NUXT_PUBLIC_TURNSTILE_ENABLED":"false",
    "NUXT_PUBLIC_TMDB_IMAGE_BASE":API+"/t/p",
    "NUXT_APP_SECRET":secrets.token_urlsafe(48), "NUXT_SESSION_COOKIE_SECURE":"false",
    "NODE_ENV":"production",
}
results=[]
logs=[open(OUT/f"{name}.log","w") for name in ("fixture","app")]
processes=[
    subprocess.Popen(["node",file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT)
    for file,log in zip(("scripts/qa/collections-mock-api.ts",".output/server/index.mjs"),logs)
]
def ready():
    for _ in range(150):
        try:
            urllib.request.urlopen(ORIGIN,timeout=1).close()
            return
        except Exception:
            time.sleep(.2)
    raise RuntimeError("Synthetic application did not become ready")
def block(route):
    url=urlparse(route.request.url)
    if f"{url.scheme}://{url.netloc}" in (ORIGIN,API,f"ws://127.0.0.1:{PORT}") or url.scheme in ("blob","data","about"):
        route.continue_()
    elif url.hostname=="fonts.googleapis.com":
        route.fulfill(status=200,content_type="text/css",body="")
    else:
        route.abort()
def hydrate(page):
    page.wait_for_function("""() => {const app=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(app)&&app.config.globalProperties?.$nuxt?.isHydrating!==true}""")
def shot(page,prefix,phase,width,theme):
    expect(page.locator("html")).to_have_attribute("data-theme",theme)
    dims=page.evaluate("""() => ({
      document:document.documentElement.scrollWidth,
      body:document.body.scrollWidth,
      tabs:document.querySelector('.mm-friends-tabs')?.scrollWidth,
      tabsWidth:document.querySelector('.mm-friends-tabs')?.clientWidth
    })""")
    assert dims["document"]<=width+2 and dims["body"]<=width+2,dims
    if dims["tabsWidth"] is not None:
        assert dims["tabs"]<=dims["tabsWidth"]+2,dims
        targets=page.locator(".mm-friends-tab, .mm-friend-actions button").evaluate_all("els=>els.map(e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height}))")
        assert all(target["height"]>=43.5 and target["width"]>=44 for target in targets),targets
    page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
    page.screenshot(path=str(OUT/f"{prefix}-{phase}.png"),full_page=True,animations="disabled")
    return dims

try:
    ready()
    with sync_playwright() as p:
        browser=p.chromium.launch()
        for locale in ("pt-BR","en"):
            messages=json.loads((ROOT/"i18n"/"locales"/locale/"friendships.json").read_text())
            rec_messages=json.loads((ROOT/"i18n"/"locales"/locale/"recommendations.json").read_text())
            shell=json.loads((ROOT/"i18n"/"locales"/locale/"shell.json").read_text())
            for theme in ("dark","light"):
                for width,height in ((320,720),(390,844),(1440,900)):
                    prefix=f"{locale}-{theme}-{width}"
                    context=browser.new_context(viewport={"width":width,"height":height},color_scheme=theme,service_workers="block",has_touch=width<761)
                    context.route("**/*",block)
                    context.add_cookies([{"name":"theme","value":theme,"url":ORIGIN},{"name":"moviemux-language","value":locale,"url":ORIGIN}])
                    assert context.request.post(API+"/qa/friendships/reset").status==204
                    login=context.request.post(ORIGIN+"/api/login",headers={"Origin":ORIGIN},data={"email":"demo@moviemux.test","password":"fictional-test-only"})
                    assert login.ok
                    page=context.new_page()
                    page.set_default_timeout(15000)
                    errors=[]
                    failed_http=[]
                    writes=[]
                    page.on("pageerror",lambda error:errors.append(str(error)))
                    def observe(response):
                        path=urlparse(response.url).path
                        if path.startswith(("/api/friendships","/api/recommendations")) and response.status>=400:
                            failed_http.append({"path":path,"status":response.status})
                        if path.startswith("/api/friendships") and response.request.method=="POST":
                            writes.append({"path":path,"status":response.status})
                    page.on("response",observe)
                    stage="entry"
                    try:
                        response=page.goto(ORIGIN+"/friends",wait_until="domcontentloaded")
                        assert response and response.ok
                        hydrate(page)
                        panel=page.get_by_role("tabpanel")
                        expect(panel).to_have_attribute("aria-busy","false")
                        expect(panel.locator(".mm-friend-card")).to_have_count(1)
                        expect(panel).to_contain_text("João QA")
                        if width<761:
                            page.get_by_role("button",name=shell["menuOpen"]).click()
                            expect(page.locator('#primary-sidebar a[href="/friends"]')).to_be_visible()
                            page.get_by_role("button",name=shell["navClose"]).click()
                        else:
                            expect(page.locator('#primary-sidebar a[href="/friends"]')).to_be_visible()
                        shot(page,prefix,"accepted",width,theme)
                        def select(label):
                            toggle=page.get_by_role("tab",name=messages[label],exact=True)
                            if width<761: toggle.tap()
                            else: toggle.click()
                            expect(toggle).to_have_attribute("aria-selected","true")
                            expect(panel).to_have_attribute("aria-busy","false")
                        def row(name):
                            return panel.locator(".mm-friend-card").filter(has_text=name)
                        def click_action(name,action,suffix,status=204):
                            with page.expect_response(lambda r:r.request.method=="POST" and urlparse(r.url).path.endswith(suffix)) as request:
                                row(name).locator(".mm-friend-"+action).click()
                            assert request.value.status==status
                            expect(panel).to_have_attribute("aria-busy","false")
                        def confirm_action(name,action,suffix):
                            before=len(writes)
                            row(name).locator(".mm-friend-"+action).click()
                            dialog=page.locator("dialog[open]").filter(has=page.locator(".mm-friend-confirmation"))
                            expect(dialog).to_be_visible()
                            expect(dialog).to_contain_text(name)
                            assert len(writes)==before
                            with page.expect_response(lambda r:r.request.method=="POST" and urlparse(r.url).path.endswith(suffix)) as request:
                                dialog.locator(".mm-friend-confirm").click()
                            assert request.value.status==204
                            expect(dialog).not_to_be_visible()
                            expect(panel).to_have_attribute("aria-busy","false")

                        stage="cancel-confirmation"
                        row("João QA").locator(".mm-friend-remove").click()
                        dialog=page.locator("dialog[open]").filter(has=page.locator(".mm-friend-confirmation"))
                        expect(dialog).to_be_visible()
                        expect(dialog.get_by_role("button",name=messages["cancel"],exact=True)).to_be_focused()
                        shot(page,prefix,"remove-confirm",width,theme)
                        dialog.get_by_role("button",name=messages["cancel"],exact=True).click()
                        expect(dialog).not_to_be_visible()
                        expect(row("João QA")).to_be_visible()
                        assert not writes

                        stage="request"
                        select("candidates")
                        expect(row("Ana QA")).to_be_visible()
                        expect(panel.locator(".mm-friend-block")).to_have_count(0)
                        shot(page,prefix,"candidates",width,theme)
                        click_action("Ana QA","request","/friendships/requests",201)
                        expect(panel).to_contain_text(messages["requestSuccess"])
                        expect(row("Ana QA")).to_have_count(0)
                        select("outgoing")
                        expect(row("Ana QA")).to_be_visible()
                        expect(row("Pedro QA")).to_be_visible()
                        expect(panel.locator(".mm-friend-accept")).to_have_count(0)
                        confirm_action("Ana QA","remove","/remove")
                        expect(row("Ana QA")).to_have_count(0)

                        stage="incoming"
                        # Desktop also exercises native roving keyboard tabs.
                        if width>=761:
                            current=page.get_by_role("tab",name=messages["outgoing"],exact=True)
                            current.focus();current.press("ArrowLeft")
                            incoming=page.get_by_role("tab",name=messages["incoming"],exact=True)
                            expect(incoming).to_be_focused()
                            expect(incoming).to_have_attribute("aria-selected","true")
                            expect(panel).to_have_attribute("aria-busy","false")
                        else: select("incoming")
                        expect(row("Marina QA")).to_be_visible()
                        expect(row("Clara QA")).to_be_visible()
                        expect(row("Marina QA").locator(".mm-identity-badge-art")).to_have_count(2)
                        shot(page,prefix,"incoming",width,theme)
                        click_action("Marina QA","accept","/accept")
                        expect(row("Marina QA")).to_have_count(0)
                        click_action("Clara QA","decline","/decline")
                        expect(panel.locator(".mm-friend-card")).to_have_count(0)

                        stage="block-unblock"
                        select("accepted")
                        expect(row("Marina QA")).to_be_visible()
                        confirm_action("Marina QA","block","/block")
                        expect(row("Marina QA")).to_have_count(0)
                        select("blocked")
                        expect(row("Marina QA")).to_be_visible()
                        expect(row("Lia QA")).to_be_visible()
                        shot(page,prefix,"blocked",width,theme)
                        click_action("Marina QA","unblock","/unblock")
                        expect(row("Marina QA")).to_have_count(0)
                        select("accepted")
                        expect(row("Marina QA")).to_have_count(0)
                        confirm_action("João QA","remove","/remove")
                        expect(panel.locator(".mm-friend-card")).to_have_count(0)

                        stage="accepted-only recommendations"
                        page.goto(ORIGIN+"/recommendations",wait_until="domcontentloaded");hydrate(page)
                        historical=page.locator(".mm-recommendation-card")
                        expect(historical).to_contain_text("Marina QA")
                        expect(historical).to_contain_text("Entre estrelas")
                        page.goto(ORIGIN+FILM,wait_until="domcontentloaded");hydrate(page)
                        page.locator(".mm-recommend-media").click()
                        composer=page.get_by_role("dialog",name=rec_messages["title"],exact=True)
                        empty=composer.locator(".mm-recommend-empty-friends")
                        expect(empty).to_be_visible()
                        expect(composer.locator("input[type=radio]")).to_have_count(0)
                        expect(composer.locator("button[type=submit]")).to_be_disabled()
                        shot(page,prefix,"no-friend-recipient",width,theme)
                        empty.get_by_role("link",name=messages["findFriends"]).click()
                        page.wait_for_url("**/friends?view=CANDIDATES")
                        expect(page.get_by_role("tab",name=messages["candidates"],exact=True)).to_have_attribute("aria-selected","true")
                        assert not errors,errors
                        assert not failed_http,failed_http
                        assert len(writes)==7,writes
                        results.append({"case":prefix,"writes":writes,"passed":True})
                        print(prefix,"PASS",flush=True)
                    except Exception as error:
                        try: page.screenshot(path=str(OUT/f"{prefix}-failure.png"),full_page=True,animations="disabled")
                        except Exception: pass
                        results.append({"case":prefix,"stage":stage,"error":str(error),"writes":writes,"passed":False})
                        raise
                    finally:
                        context.close()
        browser.close()
finally:
    (OUT/"report.json").write_text(json.dumps(results,indent=2,ensure_ascii=False))
    for process in processes:
        process.terminate()
    for process in processes:
        try: process.wait(timeout=10)
        except subprocess.TimeoutExpired: process.kill()
    for log in logs:
        log.close()
