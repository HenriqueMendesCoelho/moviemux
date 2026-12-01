"""Real browser checks for earned-only badge artwork, using synthetic local fixtures."""
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import time
import urllib.request
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(os.environ.get("QA_MYSTERY_OUT", ROOT / "qa-artifacts" / "mystery-badges"))
OUT.mkdir(parents=True, exist_ok=True)
APP_PORT = int(os.environ.get("QA_MYSTERY_APP_PORT", "3190"))
API_PORT = APP_PORT + 1
ORIGIN = f"http://127.0.0.1:{APP_PORT}"
API = f"http://127.0.0.1:{API_PORT}"
LEVEL = int(os.environ.get("QA_PROGRESSION_LEVEL", "93"))
MILESTONES = [10,20,30,40,50,60,70,80,90,100,200,300,400,500,600,700,800,900,1000]
ART = {level:json.loads((ROOT/"public"/"level-badge-art"/f"{level}.json").read_text()) for level in MILESTONES}
EARNED = {level for level in MILESTONES if level <= LEVEL}
FUTURE = set(MILESTONES) - EARNED
CURRENT = {max(EARNED)} if EARNED else set()
env = {
    **os.environ, "HOST":"127.0.0.1","PORT":str(APP_PORT),
    "QA_API_PORT":str(API_PORT),"QA_PROGRESSION_LEVEL":str(LEVEL),
    "NUXT_API_UPSTREAM":API,"NUXT_SOCKET_UPSTREAM":"",
    "NUXT_TRUSTED_ORIGINS":ORIGIN,"NUXT_PUBLIC_TURNSTILE_ENABLED":"false",
    "NUXT_APP_SECRET":secrets.token_urlsafe(48),"NUXT_SESSION_COOKIE_SECURE":"false",
    "NODE_ENV":"production",
}
results = []

# Real generated client output cannot contain any of the original motif data.
# JSON artwork files must not be in the generated Workbox precache.
public = ROOT / ".output" / "public"
for bundle in (public / "_nuxt").rglob("*.js"):
    text = bundle.read_text(errors="replace")
    assert not any(record["motif"] in text for record in ART.values()), f"Artwork eagerly bundled: {bundle.name}"
workers = list(public.rglob("sw.js"))
assert workers, "Generated PWA worker not found"
assert all("level-badge-art/" not in worker.read_text(errors="replace") for worker in workers), "Artwork unexpectedly precached"

def ready():
    for _ in range(150):
        try:
            with urllib.request.urlopen(ORIGIN, timeout=1) as response:
                if response.status == 200: return
        except Exception: time.sleep(.2)
    raise RuntimeError("Synthetic app did not become ready")

def block_external(route):
    url = urlparse(route.request.url)
    if url.scheme in ("blob","data","about") or (url.hostname == "127.0.0.1" and url.port in (APP_PORT,API_PORT)):
        route.continue_()
    elif url.hostname == "fonts.googleapis.com":
        route.fulfill(status=200, content_type="text/css", body="")
    else: route.abort()

def assert_closed(page):
    expect(page.locator(".xp-profile [role=progressbar]")).to_be_visible(timeout=12000)
    toggle=page.locator(".xp-gallery-toggle")
    expect(toggle).to_be_visible()
    expect(toggle).to_have_attribute("aria-expanded","false")
    expect(toggle).to_have_attribute("aria-controls","xp-gallery-content")
    assert toggle.evaluate("el => el.tagName === 'BUTTON'"), "Disclosure must be a native button"
    assert toggle.inner_text().strip() or toggle.get_attribute("aria-label"), "Disclosure needs an accessible name"
    expect(page.locator("#xp-gallery-content")).to_be_hidden()
    expect(page.locator(".xp-gallery-content, .xp-badge, .xp-legacy")).to_have_count(0)
    if CURRENT:
        expect(page.locator(".xp-status-box .xp-real-art")).to_have_count(1,timeout=12000)
    else:
        expect(page.locator(".xp-status-box .xp-real-art")).to_have_count(0)
        expect(page.locator(".xp-status-box .xp-level-symbol")).to_be_visible()
    return toggle

def activate(page,toggle,width,opening):
    if width < 761:
        bounds=toggle.bounding_box()
        assert bounds and bounds["height"] >= 44 and bounds["width"] >= 44, bounds
        toggle.tap()
    else:
        toggle.focus()
        expect(toggle).to_be_focused()
        toggle.press("Enter" if opening else "Space")
        expect(toggle).to_be_focused()
    expect(toggle).to_have_attribute("aria-expanded","true" if opening else "false")
    if opening:
        expect(page.locator("#xp-gallery-content")).to_be_visible()
        expect(page.locator("#xp-gallery-content > .xp-gallery-content")).to_be_visible()
    else:
        assert_closed(page)

def dimensions(page,width,theme):
    dims=page.evaluate("""() => ({
      width:document.documentElement.scrollWidth,
      body:document.body.scrollWidth,
      height:document.documentElement.scrollHeight,
      theme:document.documentElement.dataset.theme
    })""")
    assert dims["width"]<=width+2 and dims["body"]<=width+2 and dims["theme"]==theme,dims
    return dims

def capture(page,filename):
    page.evaluate("document.fonts.ready")
    page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
    page.screenshot(path=str(OUT/filename),full_page=True,animations="disabled")

logs = [open(OUT/"fixture.log","w"),open(OUT/"app.log","w")]
processes = [
    subprocess.Popen(["node","scripts/qa/collections-mock-api.ts"],cwd=ROOT,env=env,stdout=logs[0],stderr=subprocess.STDOUT),
    subprocess.Popen(["node",".output/server/index.mjs"],cwd=ROOT,env=env,stdout=logs[1],stderr=subprocess.STDOUT),
]
try:
    ready()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for locale in ("pt-BR","en"):
            messages=json.loads((ROOT/"i18n"/"locales"/locale/"progression.json").read_text())
            for theme in ("dark","light"):
                for width in (320,390,1440):
                    height={320:720,390:844,1440:900}[width]
                    context=browser.new_context(viewport={"width":width,"height":height},color_scheme=theme,service_workers="block",reduced_motion="reduce",has_touch=width<761)
                    context.route("**/*",block_external)
                    context.add_cookies([{"name":"theme","value":theme,"url":ORIGIN},{"name":"moviemux-language","value":locale,"url":ORIGIN}])
                    login=context.request.post(ORIGIN+"/api/login",headers={"Origin":ORIGIN},data={"email":"demo@moviemux.test","password":"fictional-test-only"})
                    assert login.ok
                    if LEVEL == 1:
                        session = login.json()
                        revoke = context.request.put(
                            ORIGIN + "/api/progression/admin/accounts/" + session["user"]["id"] + "/legacy-badge",
                            headers={"Origin":ORIGIN,"X-CSRF-Token":session["csrfToken"]},
                            data={"granted":False},
                        )
                        assert revoke.status == 204
                    page=context.new_page()
                    requests=[]
                    responses=[]
                    def asset_level(url):
                        match=re.fullmatch(r"/level-badge-art/(\d+)\.json",urlparse(url).path)
                        return int(match[1]) if match else None
                    def request_seen(request):
                        level=asset_level(request.url)
                        if level is not None: requests.append(level)
                    def response_seen(response):
                        level=asset_level(response.url)
                        if level is not None: responses.append((level,response.status))
                    page.on("request",request_seen)
                    page.on("response",response_seen)
                    prefix=f"{locale}-{theme}-{width}-level{LEVEL}"
                    try:
                        response=page.goto(ORIGIN+"/profile",wait_until="domcontentloaded")
                        assert response and response.ok
                        html=response.text()
                        assert not any(ART[level]["motif"] in html for level in FUTURE), "Future artwork in SSR document"
                        toggle=assert_closed(page)
                        page.wait_for_function("Boolean(document.querySelector('#__nuxt')?.__vue_app__)")
                        page.wait_for_function("document.documentElement.dataset.theme === " + json.dumps(theme))
                        page.wait_for_timeout(400)
                        assert set(requests)==CURRENT, {"stage":"default_closed","expected":sorted(CURRENT),"actual":sorted(set(requests))}
                        assert set(level for level,status in responses if status in (200,304))==CURRENT,responses
                        closed_requests=sorted(set(requests))
                        capture(page,prefix+"-profile-closed.png")
                        closed_dims=dimensions(page,width,theme)
                        activate(page,toggle,width,True)
                        expect(page.locator(".xp-badge")).to_have_count(19)
                        expect(page.locator(".xp-badge.xp-earned .xp-real-art")).to_have_count(len(EARNED),timeout=12000)
                        expect(page.locator(".xp-badge.xp-locked .xp-mystery")).to_have_count(len(FUTURE))
                        expect(page.locator(".xp-badge.xp-earned .xp-badge-name")).to_have_count(len(EARNED))
                        legacy=page.locator(".xp-legacy")
                        if LEVEL == 1:
                            expect(legacy.locator(".xp-mystery")).to_have_count(1)
                            expect(legacy.locator(".xp-legacy-art")).to_have_count(0)
                            assert legacy.inner_text().strip()==messages["locked"]
                        else:
                            expect(legacy.locator(".xp-legacy-art")).to_have_count(1)
                            assert messages["legacy"] in legacy.inner_text()
                        expect(page.locator(".xp-badge.xp-locked .xp-real-art, .xp-badge.xp-locked .xp-badge-name, .xp-badge.xp-locked [title], .xp-badge.xp-locked [alt]")).to_have_count(0)
                        future_tiles=page.locator(".xp-badge.xp-locked").all()
                        if future_tiles:
                            silhouettes=[tile.locator(".xp-mystery").evaluate("el => el.outerHTML") for tile in future_tiles]
                            assert len(set(silhouettes))==1, "Future silhouettes differ"
                            for tile in future_tiles:
                                assert messages["locked"] in tile.inner_text()
                                assert all(messages["badges"][ART[level]["name"]] not in tile.inner_text() for level in FUTURE)
                                assert tile.locator(".xp-mystery").get_attribute("aria-hidden")=="true"
                        page.wait_for_timeout(400)
                        assert set(requests)==EARNED, {"expected":sorted(EARNED),"actual":sorted(set(requests))}
                        assert set(level for level,status in responses if status in (200,304))==EARNED, responses
                        capture(page,prefix+"-profile-open.png")
                        expanded_dims=dimensions(page,width,theme)
                        assert expanded_dims["height"] > closed_dims["height"] + 100,{"closed":closed_dims,"expanded":expanded_dims}
                        if width==1440:
                            page.locator(".xp-gallery-content").screenshot(path=str(OUT/(prefix+"-gallery.png")),animations="disabled")
                        requested_open=sorted(set(requests))
                        activate(page,toggle,width,False)
                        page.wait_for_timeout(250)
                        collapsed_dims=dimensions(page,width,theme)
                        assert abs(collapsed_dims["height"]-closed_dims["height"])<=3,{"closed":closed_dims,"collapsed":collapsed_dims}
                        assert set(requests)==EARNED, {"stage":"collapsed","actual":sorted(set(requests))}
                        # Reload must default to collapsed again, without a persisted
                        # disclosure or fetching other already-earned gallery artwork.
                        requests.clear()
                        responses.clear()
                        response=page.reload(wait_until="domcontentloaded")
                        assert response and response.ok
                        assert_closed(page)
                        page.wait_for_timeout(400)
                        assert set(requests)==CURRENT, {"stage":"reload_closed","expected":sorted(CURRENT),"actual":sorted(set(requests))}
                        assert set(level for level,status in responses if status in (200,304))==CURRENT,responses
                        results.append({"case":prefix,"earned":len(EARNED),"locked":len(FUTURE),"requested":requested_open,"closed_requested":closed_requests,"reloaded_closed_requested":sorted(set(requests)),"closed_height":closed_dims["height"],"expanded_height":expanded_dims["height"],"collapsed_height":collapsed_dims["height"],"activation":"touch" if width<761 else "keyboard","passed":True})
                        print(prefix,"PASS",flush=True)
                    except Exception:
                        page.screenshot(path=str(OUT/(prefix+"-failure.png")),full_page=True,animations="disabled")
                        results.append({"case":prefix,"requested":sorted(set(requests)),"responses":responses,"passed":False})
                        raise
                    finally: context.close()
        browser.close()
finally:
    (OUT/"report.json").write_text(json.dumps(results,indent=2))
    for process in processes: process.terminate()
    for process in processes:
        try: process.wait(timeout=10)
        except subprocess.TimeoutExpired: process.kill()
    for log in logs: log.close()
