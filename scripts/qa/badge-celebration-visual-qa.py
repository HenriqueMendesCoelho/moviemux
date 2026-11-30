"""Synthetic localhost Chromium acceptance of durable earned-badge celebration."""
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
OUT = ROOT / "qa-artifacts" / "badge-celebration"
OUT.mkdir(parents=True, exist_ok=True)
APP_PORT = 3198
API_PORT = APP_PORT + 1
ORIGIN = f"http://127.0.0.1:{APP_PORT}"
API = f"http://127.0.0.1:{API_PORT}"
env = {
    **os.environ, "HOST": "127.0.0.1", "PORT": str(APP_PORT),
    "QA_API_PORT": str(API_PORT), "QA_BADGE_CELEBRATION": "true", "QA_IDENTITY_BADGES": "false",
    "NUXT_API_UPSTREAM": API, "NUXT_SOCKET_UPSTREAM": "",
    "NUXT_TRUSTED_ORIGINS": ORIGIN, "NUXT_PUBLIC_TURNSTILE_ENABLED": "false",
    "NUXT_APP_SECRET": secrets.token_urlsafe(48), "NUXT_SESSION_COOKIE_SECURE": "false",
    "NODE_ENV": "production",
}
def fixture(**state):
    request = urllib.request.Request(API + "/qa/badge-celebration-state",
      data=json.dumps(state).encode(), headers={"Content-Type":"application/json"},method="POST")
    with urllib.request.urlopen(request, timeout=3) as response:
        assert response.status == 204
def metrics():
    with urllib.request.urlopen(API + "/qa/progression-metrics", timeout=3) as response:
        return json.load(response)
def wait_metric(page, pred):
    for _ in range(60):
        value = metrics()
        if pred(value): return value
        page.wait_for_timeout(100)
    raise AssertionError(value)
def route_local(route):
    url = urlparse(route.request.url)
    if url.scheme in ("data","blob","about") or (url.hostname == "127.0.0.1" and url.port in (APP_PORT,API_PORT)):
        route.continue_()
    elif url.hostname == "fonts.googleapis.com":
        route.fulfill(status=200, content_type="text/css", body="")
    else:
        route.abort()
def login(browser, locale, theme, width, reduced):
    context = browser.new_context(viewport={"width":width,"height":900 if width==1440 else 844},
      color_scheme=theme, reduced_motion="reduce" if reduced else "no-preference", service_workers="block")
    context.route("**/*",route_local)
    context.add_cookies([
      {"name":"moviemux-language","value":locale,"url":ORIGIN},
      {"name":"theme","value":theme,"url":ORIGIN}])
    response=context.request.post(ORIGIN+"/api/login",headers={"Origin":ORIGIN,"Content-Type":"application/json"},
      data={"email":"demo@moviemux.test","password":"fictional-test-only"})
    assert response.ok,response.status
    page=context.new_page()
    return context,page
def dialog(page):
    return page.locator("dialog.mm-celebration-dialog")
def opened(page, count):
    d=dialog(page)
    expect(d).to_be_visible(timeout=15000)
    expect(d.locator(".mm-identity-badge-art")).to_have_count(count,timeout=10000)
    return d
def screenshot(page,name):
    page.evaluate("document.fonts.ready")
    page.wait_for_timeout(650)
    page.screenshot(path=str(OUT / (name+".png")),animations="disabled")
def no_replay(page):
    # Wait for the authenticated current projection to complete, then verify no modal.
    expect(page.locator(".mm-user .mm-identity-badges")).to_be_attached(timeout=15000)
    page.wait_for_timeout(350)
    expect(dialog(page)).not_to_be_visible()
report=[]
logs=[open(OUT/"fixture.log","w"),open(OUT/"app.log","w")]
processes=[subprocess.Popen(["node","scripts/qa/collections-mock-api.ts"],cwd=ROOT,env=env,stdout=logs[0],stderr=subprocess.STDOUT),
           subprocess.Popen(["node",".output/server/index.mjs"],cwd=ROOT,env=env,stdout=logs[1],stderr=subprocess.STDOUT)]
try:
    for _ in range(150):
        try:
            with urllib.request.urlopen(ORIGIN,timeout=1) as response:
                if response.status==200: break
        except Exception: time.sleep(.2)
    else: raise RuntimeError("fixture app did not start")
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        for locale,theme,width,reduced in [("pt-BR","dark",1440,False),("en","light",1440,False),
                                          ("en","dark",390,True),("pt-BR","light",390,True)]:
            fixture(level=93,legacy=True,reset=True,fail_ack=False)
            context,page=login(browser,locale,theme,width,reduced)
            art_requests=[]
            page.on("request",lambda r: art_requests.append(urlparse(r.url).path) if "/level-badge-art/" in r.url else None)
            initial_navigation=metrics()["navigation_count"]
            page.goto(ORIGIN+"/movies/collections")
            d=opened(page,2)
            # Real bounded visible dialog, earned art only, accessible labels, reduced motion.
            rect=d.bounding_box()
            assert rect and rect["x"]>=0 and rect["x"]+rect["width"]<=width+1,rect
            names=[e.get_attribute("aria-label") for e in d.locator(".mm-identity-badge-art").all()]
            assert all(names) and any("90" in n for n in names),names
            animation=d.locator(".mm-identity-badge-art").first.evaluate("e=>getComputedStyle(e).animationName")
            assert (animation=="none")==reduced,animation
            assert metrics()["acknowledgement_count"]==0
            screenshot(page,f"{theme}-{width}-first-unlock")
            d.locator(".mm-celebration-content button").click()
            expect(d).not_to_be_visible()
            state=wait_metric(page,lambda m:m["acknowledged_level_badge"]==90 and m["acknowledged_legacy_badge"])
            assert state["acknowledgement_count"]==1 and state["navigation_count"]==initial_navigation,state
            assert art_requests and all(p.endswith("/90.json") for p in art_requests),art_requests
            page.reload()
            no_replay(page)
            assert metrics()["acknowledgement_count"]==1
            # A newly confirmed milestone while using the app, not a new Legacy.
            fixture(level=100)
            if width==390:
                # Mobile navigation drawer may be closed: use deliberate authenticated SPA navigation.
                page.locator(".mm-mobile-menu").click()
            page.locator(".mm-user").click()
            d=opened(page,1)
            expect(d.locator(".mm-celebration-list")).to_contain_text("100")
            screenshot(page,f"{theme}-{width}-new-milestone")
            page.keyboard.press("Escape")
            expect(d).not_to_be_visible()
            state=wait_metric(page,lambda m:m["acknowledged_level_badge"]==100)
            assert state["acknowledgement_count"]==2,state
            report.append({"locale":locale,"theme":theme,"width":width,"reducedMotion":reduced,
              "animation":animation,"initialLabels":names,"initialArtOnlyEarned":True,
              "ackAfterDismiss":True,"noReplay":True,"newMilestoneEscape":True})
            context.close()
        # Interrupted or failed confirmation stays eligible next login, never traps current UI.
        fixture(level=200,legacy=False,reset=True,fail_ack=False)
        context,page=login(browser,"pt-BR","dark",1440,False)
        page.goto(ORIGIN+"/movies/collections")
        opened(page,1)
        context.close()
        assert metrics()["acknowledgement_count"]==0
        fixture(fail_ack=True)
        context,page=login(browser,"pt-BR","dark",1440,False)
        page.goto(ORIGIN+"/movies/collections")
        d=opened(page,1)
        d.locator(".mm-celebration-content button").click()
        expect(d).not_to_be_visible()
        wait_metric(page,lambda m:m["acknowledgement_count"]==1)
        page.locator(".mm-user").click()
        expect(page.locator(".xp-profile")).to_be_visible()
        page.wait_for_timeout(400)
        expect(d).not_to_be_visible()
        context.close()
        context,page=login(browser,"pt-BR","dark",1440,False)
        page.goto(ORIGIN+"/movies/collections")
        d=opened(page,1)
        d.locator(".mm-celebration-content button").click()
        expect(d).not_to_be_visible()
        state=wait_metric(page,lambda m:m["acknowledged_level_badge"]==200)
        assert state["acknowledgement_count"]==2,state
        report.append({"interruptedEligible":True,"failedAckNonblocking":True,
          "failedAckNoSameSessionReplay":True,"newLoginAcknowledged":True})
        context.close()
        browser.close()
finally:
    (OUT/"report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2))
    for p in processes:
        p.terminate()
    for p in processes:
        p.wait(timeout=10)
    for log in logs: log.close()
