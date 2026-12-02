"""Two actual generated service worker revisions on synthetic localhost only."""
from __future__ import annotations
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import http.client
import json
import os
from pathlib import Path
import secrets
import subprocess
import threading
import time
import urllib.request
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "qa-artifacts" / "pwa-update"
OUT.mkdir(parents=True, exist_ok=True)
PROXY_PORT, APP_PORT, API_PORT = 3210, 3211, 3212
ORIGIN = f"http://127.0.0.1:{PROXY_PORT}"
API = f"http://127.0.0.1:{API_PORT}"
HOME = "/movies/collections"
SETTINGS = HOME + "/11111111-1111-4111-8111-111111111111/settings"
MODE = os.environ.get("QA_PWA_UPDATE_EXPECT", "candidate")
WORKER = (ROOT / ".output/public/sw.js").read_bytes()
state = {"revision": "A", "requests": []}
request_lock = threading.Lock()
hop = {"connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade", "content-length"}

class Proxy(BaseHTTPRequestHandler):
    def log_message(self, *args): pass
    def serve(self):
        if urlparse(self.path).path == "/sw.js":
            with request_lock:
                revision = state["revision"]
                state["requests"].append(revision)
            # Both versions run the exact produced Workbox code; a byte-distinct
            # marker models the changed generated script of a later deployment.
            body = WORKER + f"\n/* synthetic QA revision {revision} */\n".encode()
            self.send_response(200)
            self.send_header("content-type", "application/javascript")
            self.send_header("cache-control", "no-store, max-age=0")
            self.send_header("service-worker-allowed", "/")
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD": self.wfile.write(body)
            return
        connection = http.client.HTTPConnection("127.0.0.1", APP_PORT, timeout=30)
        try:
            length = int(self.headers.get("content-length", "0"))
            payload = self.rfile.read(length) if length else None
            headers = {key: value for key, value in self.headers.items() if key.lower() not in hop}
            connection.request(self.command, self.path, body=payload, headers=headers)
            response = connection.getresponse()
            body = response.read()
            self.send_response(response.status)
            for key, value in response.getheaders():
                if key.lower() not in hop: self.send_header(key, value)
            self.send_header("content-length", str(len(body)))
            self.end_headers()
            if self.command != "HEAD": self.wfile.write(body)
        except ConnectionRefusedError:
            self.send_response(503)
            self.send_header("content-length", "0")
            self.end_headers()
        except BrokenPipeError:
            pass
        finally: connection.close()
    do_GET = do_POST = do_PATCH = do_PUT = do_DELETE = do_HEAD = serve

def revision(value):
    with request_lock: state["revision"] = value
def requests(value):
    with request_lock: return state["requests"].count(value)
def route_local(route):
    url = urlparse(route.request.url)
    if url.scheme in ("about", "data", "blob") or (url.hostname == "127.0.0.1" and url.port in (PROXY_PORT, APP_PORT, API_PORT)):
        route.continue_()
    elif url.hostname == "fonts.googleapis.com":
        route.fulfill(status=200, content_type="text/css", body="")
    else: route.abort()
def controller_ready(page):
    page.wait_for_function("navigator.serviceWorker.controller?.state === 'activated'", timeout=25000)
    page.wait_for_function("Boolean(document.querySelector('#__nuxt')?.__vue_app__)", timeout=15000)
def waiting(page):
    page.wait_for_function("async () => (await navigator.serviceWorker.getRegistration())?.waiting?.state === 'installed'", timeout=30000)
def no_waiting(page):
    return page.evaluate("async () => !(await navigator.serviceWorker.getRegistration())?.waiting")
def return_focus(page):
    tab = page.context.new_page()
    tab.goto("about:blank")
    tab.bring_to_front()
    page.wait_for_timeout(150)
    page.bring_to_front()
    # Explicitly exercise the same lifecycle event handlers in headless mode.
    page.evaluate("() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); }")
    tab.close()
def login(browser, locale="pt-BR", theme="dark", width=1440):
    context = browser.new_context(viewport={"width":width,"height":900 if width==1440 else 844},
                                  color_scheme=theme, service_workers="allow", is_mobile=width==390, has_touch=width==390)
    context.route("**/*", route_local)
    context.add_cookies([{"name":"moviemux-language","value":locale,"url":ORIGIN},
                         {"name":"theme","value":theme,"url":ORIGIN}])
    response = context.request.post(ORIGIN+"/api/login",headers={"Origin":ORIGIN,"Content-Type":"application/json"},
        data={"email":"demo@moviemux.test","password":"fictional-test-only"})
    assert response.ok, response.status
    return context

env = {**os.environ, "HOST":"127.0.0.1", "PORT":str(APP_PORT), "QA_API_PORT":str(API_PORT),
       "NUXT_API_UPSTREAM":API, "NUXT_SOCKET_UPSTREAM":"", "NUXT_TRUSTED_ORIGINS":ORIGIN,
       "NUXT_PUBLIC_TURNSTILE_ENABLED":"false", "NUXT_APP_SECRET":secrets.token_urlsafe(48),
       "NUXT_SESSION_COOKIE_SECURE":"false", "NUXT_PUBLIC_TMDB_IMAGE_BASE":API+"/t/p", "NODE_ENV":"production"}
logs = [open(OUT/"fixture.log","w"), open(OUT/"app.log","w")]
processes = [subprocess.Popen(["node","scripts/qa/collections-mock-api.ts"],cwd=ROOT,env=env,stdout=logs[0],stderr=subprocess.STDOUT),
             subprocess.Popen(["node",".output/server/index.mjs"],cwd=ROOT,env=env,stdout=logs[1],stderr=subprocess.STDOUT)]
proxy = ThreadingHTTPServer(("127.0.0.1",PROXY_PORT),Proxy)
threading.Thread(target=proxy.serve_forever,daemon=True).start()
report=[]
try:
    for _ in range(160):
        try:
            with urllib.request.urlopen(ORIGIN,timeout=1) as response:
                if response.status==200: break
        except Exception: time.sleep(.2)
    else: raise RuntimeError("Synthetic app not ready")
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        if MODE == "baseline":
            context = login(browser)
            page = context.new_page()
            page.goto(ORIGIN+HOME)
            controller_ready(page)
            expect(page.get_by_text("Uma nova versão está disponível.",exact=True)).not_to_be_visible()
            page.wait_for_timeout(6000)
            before = requests("B")
            revision("B")
            return_focus(page)
            page.wait_for_timeout(6000)
            observed = {"mode":MODE,"beforeExplicitCheckRequests":requests("B")-before,
                "waitingBeforeExplicitCheck":not no_waiting(page)}
            # Positive control: browser detects exactly the same synthetic revision
            # when explicitly asked to check, without changing application source.
            page.evaluate("async () => { const registration=await navigator.serviceWorker.getRegistration(); await registration.update(); }")
            waiting(page)
            expect(page.get_by_text("Uma nova versão está disponível.",exact=True)).to_be_visible(timeout=10000)
            observed["explicitCheckShowsPrompt"]=True
            page.screenshot(path=str(OUT/"baseline-explicit-check.png"))
            report.append(observed)
            assert observed["beforeExplicitCheckRequests"]==0 and not observed["waitingBeforeExplicitCheck"],observed
            context.close()
        else:
            localization = {
                "pt-BR": {"notice":"Uma nova versão está disponível.","warning":"Alterações não salvas serão perdidas. Atualizar e recarregar agora?"},
                "en": {"notice":"A new version is available.","warning":"Unsaved changes will be lost. Update and reload now?"},
            }
            for locale,theme,width in (("pt-BR","dark",1440),("en","light",1440),("pt-BR","dark",390),("en","light",390)):
                revision("A")
                context = login(browser,locale,theme,width)
                page = context.new_page()
                page.clock.install()
                page.goto(ORIGIN+SETTINGS)
                controller_ready(page)
                field = page.locator("#collection-name")
                expect(field).to_be_visible()
                field.fill("Synthetic unsaved first-tab draft")
                other = context.new_page()
                other.goto(ORIGIN+SETTINGS)
                controller_ready(other)
                other_field = other.locator("#collection-name")
                expect(other_field).to_be_visible()
                other_field.fill("Synthetic unsaved second-tab draft")
                page.evaluate("window.__qaUnsavedPage = true")
                other.evaluate("window.__qaUnsavedPage = true")
                page.bring_to_front()
                page.wait_for_timeout(6000)
                expect(page.locator(".mm-pwa-update")).not_to_be_visible()
                before = requests("B")
                revision("B")
                return_focus(page)
                waiting(page)
                banner = page.locator(".mm-pwa-update")
                expect(banner).to_be_visible(timeout=12000)
                expect(banner).to_contain_text(localization[locale]["notice"])
                foreground_requests=requests("B")-before
                assert foreground_requests>0
                assert page.evaluate("window.__qaUnsavedPage === true")
                expect(field).to_have_value("Synthetic unsaved first-tab draft")
                rect = banner.bounding_box()
                assert rect and rect["x"]>=0 and rect["x"]+rect["width"]<=width+1,rect
                page.screenshot(path=str(OUT/f"{theme}-{width}-update-notice.png"))
                banner.screenshot(path=str(OUT/f"{theme}-{width}-notice-detail.png"))
                banner.locator("[data-pwa-action=later]").click()
                expect(banner).not_to_be_visible()
                assert not no_waiting(page)
                expect(field).to_have_value("Synthetic unsaved first-tab draft")
                page.clock.fast_forward(300001)
                expect(banner).to_be_visible(timeout=15000)
                banner.locator("[data-pwa-action=review]").click()
                expect(banner).to_contain_text(localization[locale]["warning"])
                expect(field).to_have_value("Synthetic unsaved first-tab draft")
                page.screenshot(path=str(OUT/f"{theme}-{width}-update-confirmation.png"))
                banner.screenshot(path=str(OUT/f"{theme}-{width}-confirmation-detail.png"))
                banner.locator("[data-pwa-action=cancel]").click()
                expect(banner).to_contain_text(localization[locale]["notice"])
                assert page.evaluate("window.__qaUnsavedPage === true")
                banner.locator("[data-pwa-action=review]").click()
                navigations=[]
                document_requests=[]
                other_document_requests=[]
                page.on("framenavigated",lambda frame: navigations.append(frame.url) if frame==page.main_frame else None)
                def capture_document(request, owner, target):
                    if request.resource_type == "document" and request.is_navigation_request() and request.frame == owner.main_frame:
                        target.append(request.url)
                page.on("request",lambda request:capture_document(request,page,document_requests))
                other.on("request",lambda request:capture_document(request,other,other_document_requests))
                with page.expect_navigation(wait_until="domcontentloaded",timeout=30000):
                    banner.locator("[data-pwa-action=confirm]").click()
                controller_ready(page)
                page.wait_for_timeout(400)
                assert no_waiting(page) and not page.evaluate("window.__qaUnsavedPage === true")
                diagnostic={"documentRequests":document_requests,"frameEvents":navigations,
                    "navigationType":page.evaluate("performance.getEntriesByType('navigation')[0]?.type")}
                print(json.dumps(diagnostic),flush=True)
                assert len(document_requests)==1,diagnostic
                expect(page.locator(".mm-pwa-update")).not_to_be_visible()
                # Another tab caught the same worker activation but did not accept
                # any reload. Its live form and app instance must remain intact.
                other.bring_to_front()
                expect(other_field).to_have_value("Synthetic unsaved second-tab draft")
                assert other.evaluate("window.__qaUnsavedPage === true") and not other_document_requests,other_document_requests
                expect(other.locator(".mm-pwa-update")).to_be_visible(timeout=15000)
                inventory=page.evaluate("""async () => {
                  const paths=[];
                  for(const key of await caches.keys())
                    for(const request of await (await caches.open(key)).keys()) paths.push(new URL(request.url).pathname);
                  return paths;
                }""")
                assert "/offline.html" in inventory
                assert not any(p.startswith(("/api/","/movies/collections","/profile","/adm","/movie/discover")) or p=="/offline" for p in inventory),inventory
                context.set_offline(True)
                offline=page.goto(ORIGIN+SETTINGS,wait_until="domcontentloaded",timeout=20000)
                assert offline is not None and offline.ok and offline.from_service_worker
                expect(page.locator("h1")).to_have_text("Um intervalo na sessão." if locale=="pt-BR" else "An intermission.")
                context.set_offline(False)
                report.append({"mode":MODE,"locale":locale,"theme":theme,"width":width,
                  "foregroundUpdateRequests":foreground_requests,"waitingPrompt":True,
                  "laterPreservedDraft":True,"confirmationCancelledPreservedDraft":True,
                  "explicitActivationReloadCount":len(document_requests),"frameNavigationEvents":len(navigations),
                  "navigationType":diagnostic["navigationType"],"otherTabDocumentRequests":len(other_document_requests),"otherTabPreservedDraft":True,
                  "otherTabOfferedManualRefresh":True,"privateCacheEntries":0,"offlineFallback":True})
                context.close()
        browser.close()
finally:
    (OUT/"report.json").write_text(json.dumps(report,indent=2,ensure_ascii=False))
    proxy.shutdown()
    for process in processes: process.terminate()
    for process in processes:
        try: process.wait(timeout=10)
        except subprocess.TimeoutExpired: process.kill()
    for log in logs: log.close()
