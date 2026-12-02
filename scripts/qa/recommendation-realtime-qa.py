"""Real Chromium and compiled BFF recommendation invalidation QA, loopback fixtures only."""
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
OUT = Path(os.environ.get("QA_RECOMMENDATION_REALTIME_OUT", ROOT / "qa-artifacts" / "recommendation-realtime"))
OUT.mkdir(parents=True, exist_ok=True)
PORT = int(os.environ.get("QA_RECOMMENDATION_REALTIME_PORT", "3210"))
ORIGIN = f"http://127.0.0.1:{PORT}"
API = f"http://127.0.0.1:{PORT+1}"
SOCKET = f"http://127.0.0.1:{PORT+2}"
env = {
    **os.environ, "HOST":"127.0.0.1", "PORT":str(PORT),
    "QA_API_PORT":str(PORT+1), "QA_RECOMMENDATION_SOCKET_PORT":str(PORT+2),
    "QA_RECOMMENDATIONS":"true", "NUXT_API_UPSTREAM":API,
    "NUXT_SOCKET_UPSTREAM":SOCKET, "NUXT_TRUSTED_ORIGINS":ORIGIN,
    "NUXT_PUBLIC_RECOMMENDATION_REALTIME_ENABLED":"true",
    "NUXT_PUBLIC_TURNSTILE_ENABLED":"false", "NUXT_PUBLIC_TMDB_IMAGE_BASE":API+"/t/p",
    "NUXT_APP_SECRET":secrets.token_urlsafe(48), "NUXT_SESSION_COOKIE_SECURE":"false",
    "NODE_ENV":"production",
}
results=[]
logs=[open(OUT/f"{name}.log","w") for name in ("api","socket","app")]
processes=[
    subprocess.Popen(["node",file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT)
    for file,log in zip(("scripts/qa/collections-mock-api.ts","scripts/qa/recommendation-realtime-socket-fixture.mjs",".output/server/index.mjs"),logs)
]

def state():
    with urllib.request.urlopen(SOCKET+"/qa/state",timeout=2) as response:
        return json.load(response)

def ready():
    for _ in range(150):
        try:
            urllib.request.urlopen(ORIGIN,timeout=1).close()
            state()
            return
        except Exception:
            time.sleep(.2)
    raise RuntimeError("Synthetic application did not become ready")

def post(url):
    with urllib.request.urlopen(urllib.request.Request(url,method="POST"),timeout=2) as response:
        assert response.status==204

def wait_state(page,predicate):
    for _ in range(120):
        current=state()
        if predicate(current):
            return current
        page.wait_for_timeout(100)
    raise AssertionError(f"Socket fixture state did not converge: {state()}")

def block(route):
    u=urlparse(route.request.url)
    if f"{u.scheme}://{u.netloc}" in (ORIGIN,API,SOCKET,f"ws://127.0.0.1:{PORT}") or u.scheme in ("blob","about","data"):
        route.continue_()
    elif u.hostname=="fonts.googleapis.com":
        route.fulfill(status=200,content_type="text/css",body="")
    else:
        route.abort()

def capture(page,prefix,phase):
    page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
    page.screenshot(path=str(OUT/f"{prefix}-{phase}.png"),full_page=True,animations="disabled")

try:
    ready()
    with sync_playwright() as p:
        browser=p.chromium.launch()
        for locale in ("pt-BR","en"):
            for theme in ("dark","light"):
                for width,height in ((390,844),(1440,900)):
                    prefix=f"{locale}-{theme}-{width}"
                    context=browser.new_context(viewport={"width":width,"height":height},color_scheme=theme,service_workers="block")
                    context.route("**/*",block)
                    context.add_cookies([{"name":"theme","value":theme,"url":ORIGIN},{"name":"moviemux-language","value":locale,"url":ORIGIN}])
                    post(SOCKET+"/qa/resume")
                    post(API+"/qa/recommendations/reset")
                    login=context.request.post(ORIGIN+"/api/login",headers={"Origin":ORIGIN},data={"email":"demo@moviemux.test","password":"fictional-test-only"})
                    assert login.ok
                    page=context.new_page()
                    phases=[]
                    failures=[]
                    errors=[]
                    page.on("pageerror",lambda error:errors.append(str(error)))
                    reads={"list":0,"count":0}
                    def observe(response):
                        path=urlparse(response.url).path
                        if response.request.method!="GET":
                            return
                        if path=="/api/recommendations":
                            reads["list"]+=1
                        elif path=="/api/recommendations/unread-count":
                            reads["count"]+=1
                        else:
                            return
                        if response.status!=200:
                            failures.append({"path":path,"status":response.status})
                    page.on("response",observe)
                    stage="initial"
                    try:
                        response=page.goto(ORIGIN+"/recommendations",wait_until="domcontentloaded")
                        assert response and response.ok
                        page.wait_for_function("Boolean(document.querySelector('#__nuxt')?.__vue_app__)")
                        inbox=page.locator(".mm-recommendation-inbox")
                        card=inbox.locator(".mm-recommendation-card")
                        nav=page.locator(".mm-recommendation-nav-count, .mm-mobile-recommendations > span").filter(visible=True)
                        expect(card).to_have_count(1)
                        expect(card.locator(".mm-recommendation-unread-chip")).to_be_visible()
                        expect(nav.first).to_have_text("1")
                        wait_state(page,lambda value:value["active"]==1)
                        page.wait_for_timeout(600)
                        def mark_read():
                            toggle=card.locator(".mm-recommendation-toggle")
                            if toggle.get_attribute("aria-expanded")!="true": toggle.click()
                            with page.expect_response(lambda response:urlparse(response.url).path.endswith("/read") and response.request.method=="POST") as receipt:
                                card.locator(".mm-recommendation-mark-read").click()
                            assert receipt.value.status==204
                            expect(card.locator(".mm-recommendation-unread-chip")).to_have_count(0)
                            expect(nav).to_have_count(0)
                            page.wait_for_timeout(150)
                        def expect_refresh():
                            expect(card.locator(".mm-recommendation-unread-chip")).to_be_visible(timeout=12000)
                            expect(nav.first).to_have_text("1",timeout=12000)
                        stage="burst"
                        mark_read()
                        before=dict(reads)
                        post(API+"/qa/recommendations/reset")
                        post(SOCKET+"/qa/invalidate")
                        expect_refresh()
                        page.wait_for_timeout(500)
                        burst={key:reads[key]-before[key] for key in reads}
                        assert burst=={"list":1,"count":1},burst
                        phases.append({"phase":stage,"rest_refetches":burst})
                        capture(page,prefix,"invalidated")

                        stage="upstream-reconnect"
                        mark_read()
                        before_subscriptions=state()["subscriptions"]
                        post(API+"/qa/recommendations/reset")
                        post(SOCKET+"/qa/reconnect")
                        wait_state(page,lambda value:value["active"]==1 and value["subscriptions"]>before_subscriptions)
                        expect_refresh()
                        phases.append({"phase":stage,"authoritative_rest_catch_up":True})

                        stage="network-fallback"
                        mark_read()
                        post(SOCKET+"/qa/pause")
                        wait_state(page,lambda value:value["active"]==0)
                        post(API+"/qa/recommendations/reset")
                        inbox.locator(".mm-recommendation-heading button").click()
                        expect_refresh()
                        phases.append({"phase":stage,"manual_rest_works":True})
                        capture(page,prefix,"rest-fallback")
                        assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+2")
                        assert not errors,errors
                        assert not failures,failures
                        results.append({"case":prefix,"phases":phases,"passed":True})
                        print(prefix,"PASS",flush=True)
                    except Exception as error:
                        capture(page,prefix,"failure")
                        results.append({"case":prefix,"stage":stage,"error":str(error),"phases":phases,"passed":False})
                        raise
                    finally:
                        context.close()
                        post(SOCKET+"/qa/resume")
        browser.close()
finally:
    (OUT/"report.json").write_text(json.dumps(results,indent=2))
    for process in processes:
        process.terminate()
    for process in processes:
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
    for log in logs:
        log.close()
