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
                                  color_scheme=theme, service_workers="allow")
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
            raise RuntimeError("Candidate checks are added with the verified source correction")
        browser.close()
finally:
    (OUT/"report.json").write_text(json.dumps(report,indent=2,ensure_ascii=False))
    proxy.shutdown()
    for process in processes: process.terminate()
    for process in processes:
        try: process.wait(timeout=10)
        except subprocess.TimeoutExpired: process.kill()
    for log in logs: log.close()
