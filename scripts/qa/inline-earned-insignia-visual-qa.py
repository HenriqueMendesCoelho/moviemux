"""Actual Chromium small Legacy and confirmed own/peer username, synthetic level-one owner."""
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
OUT = ROOT / "qa-artifacts" / "inline-earned-insignia"
OUT.mkdir(parents=True, exist_ok=True)
PORT = 3260
ORIGIN = f"http://127.0.0.1:{PORT}"
API = f"http://127.0.0.1:{PORT+1}"
env = {**os.environ, "HOST": "127.0.0.1", "PORT": str(PORT), "QA_API_PORT": str(PORT+1),
       "QA_FRIENDSHIPS": "true", "QA_FRIENDSHIPS_USERNAME": "true", "QA_RECOMMENDATIONS": "true",
       "QA_PROGRESSION_LEVEL": "1", "NUXT_API_UPSTREAM": API, "NUXT_SOCKET_UPSTREAM": "",
       "NUXT_TRUSTED_ORIGINS": ORIGIN, "NUXT_PUBLIC_TURNSTILE_ENABLED": "false",
       "NUXT_PUBLIC_TMDB_IMAGE_BASE": API+"/t/p", "NUXT_APP_SECRET": secrets.token_urlsafe(48),
       "NUXT_SESSION_COOKIE_SECURE": "false", "NODE_ENV": "production"}
logs = [open(OUT / f"{name}.log", "w") for name in ("fixture", "app")]
processes = [subprocess.Popen(["node", file], cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT)
             for file, log in zip(("scripts/qa/collections-mock-api.ts", ".output/server/index.mjs"), logs)]
report = []

def block(route):
    u = urlparse(route.request.url)
    if f"{u.scheme}://{u.netloc}" in (ORIGIN, API, f"ws://127.0.0.1:{PORT}") or u.scheme in ("blob", "data", "about"):
        route.continue_()
    elif u.hostname == "fonts.googleapis.com":
        route.fulfill(status=200, content_type="text/css", body="")
    else:
        route.abort()

def ready():
    for _ in range(150):
        try:
            urllib.request.urlopen(ORIGIN, timeout=1).close()
            return
        except Exception:
            time.sleep(.2)
    raise RuntimeError("Synthetic app not ready")

def hydrate(page):
    page.wait_for_function("""() => {const a=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(a)&&a.config.globalProperties?.$nuxt?.isHydrating!==true}""")

def geometry(container, label):
    result = container.evaluate("""(e, label) => {
        const a=e.querySelector(label).getBoundingClientRect();
        const b=e.querySelector('.mm-identity-badges').getBoundingClientRect();
        const s=e.querySelector('.mm-legacy-medal-compact').getBoundingClientRect();
        return {gap:b.left-a.right,vertical:Math.abs((a.top+a.bottom-b.top-b.bottom)/2),iconWidth:s.width,iconHeight:s.height};
    }""", label)
    assert 0 <= result["gap"] <= 12 and result["vertical"] <= 4, result
    assert 16 <= result["iconWidth"] <= 26 and 16 <= result["iconHeight"] <= 28, result
    return result

try:
    ready()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for locale in ("pt-BR", "en"):
            labels = json.loads((ROOT/"i18n"/"locales"/locale/"progression.json").read_text())
            for theme in ("dark", "light"):
                for width, height in ((320,720),(390,844),(1440,900)):
                    prefix = f"{locale}-{theme}-{width}"
                    ctx = browser.new_context(viewport={"width":width,"height":height},color_scheme=theme,
                                               service_workers="block",reduced_motion="reduce",has_touch=width<761)
                    ctx.route("**/*",block)
                    ctx.add_cookies([{"name":"theme","value":theme,"url":ORIGIN},
                                     {"name":"moviemux-language","value":locale,"url":ORIGIN}])
                    assert ctx.request.post(API+"/qa/friendships/reset").status==204
                    login=ctx.request.post(ORIGIN+"/api/login",headers={"Origin":ORIGIN},
                          data={"email":"demo@moviemux.test","password":"fictional-test-only"})
                    assert login.ok
                    page=ctx.new_page();page.set_default_timeout(15000)
                    errors=[]; art=[]
                    page.on("pageerror",lambda e:errors.append(str(e)))
                    page.on("request",lambda r:art.append(urlparse(r.url).path) if "/level-badge-art/" in urlparse(r.url).path else None)
                    stage="own"
                    try:
                        page.goto(ORIGIN+"/friends?view=CANDIDATES",wait_until="domcontentloaded");hydrate(page)
                        own=page.locator(".mm-own-friendship-username")
                        expect(own.locator(".mm-own-username-identity")).to_have_count(0)
                        own.locator(".mm-username-edit").click()
                        own.locator("input").fill("@cineqa")
                        own.locator("button[type=submit]").click()
                        identity=own.locator(".mm-own-username-identity")
                        expect(identity.locator(".mm-own-username-value")).to_have_text("@cineqa")
                        expect(identity.locator(".mm-legacy-medal-compact")).to_be_visible()
                        expect(identity.locator(".mm-identity-badge-art")).to_have_count(1)
                        g=geometry(identity,".mm-own-username-value")
                        assert not art,art
                        identity.screenshot(path=str(OUT/f"{prefix}-own-handle.png"),animations="disabled")
                        stage="profile-full"
                        page.goto(ORIGIN+"/profile",wait_until="domcontentloaded");hydrate(page)
                        expect(page.locator(".mm-profile-identity .mm-legacy-medal-compact")).to_be_visible()
                        page.locator(".xp-gallery-toggle").click()
                        legacy=page.locator(".xp-legacy")
                        expect(legacy.locator(".xp-legacy-art")).to_be_visible()
                        expect(legacy.locator(".mm-legacy-medal-compact")).to_have_count(0)
                        assert legacy.locator("svg").get_attribute("viewBox")=="0 0 132 150"
                        assert not art,art
                        legacy.screenshot(path=str(OUT/f"{prefix}-original-large.png"),animations="disabled")
                        stage="peer"
                        page.goto(ORIGIN+"/friends?view=CANDIDATES",wait_until="domcontentloaded");hydrate(page)
                        lookup=page.locator(".mm-friendship-username-lookup")
                        lookup.locator("input").fill("@outsideqa")
                        lookup.locator("button[type=submit]").click()
                        peer=lookup.locator(".mm-username-lookup-result")
                        handle=peer.locator(".mm-username-handle")
                        expect(handle.locator(".mm-identity-badge-art")).to_have_count(2)
                        expect(handle.locator(".mm-legacy-medal-compact")).to_be_visible()
                        expect(peer.locator(".mm-identity-badge-art")).to_have_count(2)
                        pg=geometry(handle,"span:first-child")
                        assert set(art)=={"/level-badge-art/10.json"},art
                        medal=handle.locator(".mm-identity-badge-art").last
                        assert medal.get_attribute("aria-label")==labels["legacy"]
                        medal.focus()
                        expect(page.get_by_role("tooltip")).to_have_text(labels["legacyDescription"])
                        page.keyboard.press("Escape")
                        expect(page.get_by_role("tooltip")).to_have_count(0)
                        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+2")
                        assert not errors,errors
                        report.append({"case":prefix,"own":g,"peer":pg,"earnedRequests":art,"passed":True})
                    except Exception as error:
                        page.screenshot(path=str(OUT/f"{prefix}-failure.png"),full_page=True)
                        report.append({"case":prefix,"stage":stage,"error":str(error),"passed":False})
                        raise
                    finally:
                        ctx.close()
        browser.close()
finally:
    (OUT/"report.json").write_text(json.dumps(report,indent=2,ensure_ascii=False))
    for process in processes:process.terminate()
    for process in processes:
        try:process.wait(timeout=10)
        except subprocess.TimeoutExpired:process.kill()
    for log in logs:log.close()
