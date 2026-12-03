"""Cover appearance QA against isolated synthetic upstream and production Nuxt build."""
import argparse
import base64
import http.client
import http.cookiejar
import io
import json
import os
import re
import secrets
import subprocess
import threading
import time
import urllib.error
import urllib.request
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse
from PIL import Image, ImageChops, ImageDraw, ImageStat

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "qa-artifacts" / "resource-covers"
OUT.mkdir(parents=True, exist_ok=True)
PORT = 3360
ORIGIN = f"http://127.0.0.1:{PORT}"
UPSTREAM = f"http://127.0.0.1:{PORT+1}"
MOCK_PORT = PORT + 2
COLLECTION = "11111111-1111-4111-8111-111111111111"
LIST = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
covers = {}
records = []
pattern = re.compile(r"^/(movies/collections|user/wishlist)/([^/]+)/cover(/image)?$")
fixture = Image.new("RGB", (600, 900), "#203d69")
draw = ImageDraw.Draw(fixture)
draw.ellipse((140, 200, 440, 500), fill="#ffc26d")
draw.rectangle((0, 650, 600, 850), fill="#48d6ab")
draw.rectangle((0, 0, 170, 900), fill="#18292f")
png_buffer = io.BytesIO()
fixture.save(png_buffer, "PNG")
png = png_buffer.getvalue()

class Proxy(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass
    def send_bytes(self, status, mime, body):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)
    def handle_request(self):
        body = self.rfile.read(int(self.headers.get("Content-Length", "0")))
        match = pattern.fullmatch(self.path)
        if match:
            if not self.headers.get("Authorization"):
                return self.send_bytes(401, "application/json", b"{}")
            key = (match[1], match[2])
            if match[2] not in (COLLECTION, LIST):
                return self.send_bytes(404, "application/json", b"{}")
            if match[3]:
                if self.command != "GET" or key not in covers:
                    return self.send_bytes(404, "application/json", b"{}")
                return self.send_bytes(200, "image/jpeg", covers[key][1])
            if self.command == "PUT":
                assert self.headers.get("Content-Type") == "image/jpeg"
                im = Image.open(io.BytesIO(body))
                assert im.size == (960, 540)
                optimized = io.BytesIO()
                im.save(optimized, "JPEG", quality=52, optimize=True)
                assert optimized.tell() <= 51_200
                covers[key] = (str(uuid.uuid4()), optimized.getvalue())
            if self.command == "DELETE":
                covers.pop(key, None)
            state = {"enabled": True, "editable": True, "version": covers.get(key, (None,))[0]}
            return self.send_bytes(200, "application/json", json.dumps(state).encode())
        # Other calls remain the existing deterministic QA fixtures.
        headers = {k: v for k, v in self.headers.items() if k.lower() not in ("host", "connection")}
        connection = http.client.HTTPConnection("127.0.0.1", MOCK_PORT, timeout=10)
        try:
            connection.request(self.command, self.path, body=body or None, headers=headers)
            response = connection.getresponse()
            data = response.read()
            self.send_response(response.status)
            for k, v in response.getheaders():
                if k.lower() not in ("connection", "transfer-encoding", "content-length"):
                    self.send_header(k, v)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        finally:
            connection.close()
    do_GET = do_POST = do_PUT = do_PATCH = do_DELETE = handle_request

def smoke():
    cookiejar = http.cookiejar.CookieJar()
    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cookiejar))
    def request(path, method="GET", body=None, headers=None):
        req = urllib.request.Request(ORIGIN+path, data=body, method=method, headers=headers or {})
        try:
            with opener.open(req, timeout=10) as res:
                return res.status, res.headers, res.read()
        except urllib.error.HTTPError as e:
            return e.code, e.headers, e.read()
    assert request("/api/media-cover/collection/"+COLLECTION)[0] == 401
    status, _, login = request("/api/login","POST",json.dumps({"email":"demo@moviemux.test","password":"fictional-test-only"}).encode(),{"Origin":ORIGIN,"Content-Type":"application/json"})
    assert status == 200, status
    receipt = json.loads(login)
    csrf = receipt["csrfToken"]
    for kind, resource in (("collection",COLLECTION),("watchlist",LIST)):
        path = "/api/media-cover/"+kind+"/"+resource
        status, _, state = request(path)
        assert status == 200 and json.loads(state)["version"] is None
        image = fixture.resize((960,540))
        jpeg = io.BytesIO()
        image.save(jpeg,"JPEG",quality=80)
        headers={"Origin":ORIGIN,"Content-Type":"image/jpeg","X-CSRF-Token":csrf}
        assert request(path,"PUT",jpeg.getvalue(),{"Origin":ORIGIN,"Content-Type":"image/jpeg"})[0] == 403
        assert request(path,"PUT",jpeg.getvalue(),headers)[0] == 200
        status, metadata, raw = request(path+"/image")
        assert status == 200 and "no-store" in metadata["Cache-Control"] and len(raw) <= 51_200
        assert Image.open(io.BytesIO(raw)).size == (960,540)
        assert request(path,"DELETE",headers={"Origin":ORIGIN,"X-CSRF-Token":csrf})[0] == 200
        assert request(path+"/image")[0] == 404
    assert request("/api/public/media-cover/shared/image")[0] == 404
    records.append({"kind":"bff-http-smoke","status":"passed"})

def visual():
    from playwright.sync_api import sync_playwright, expect
    def block(route):
        u=urlparse(route.request.url)
        if f"{u.scheme}://{u.netloc}" in (ORIGIN,UPSTREAM) or u.scheme in ("blob","about","data"):
            route.continue_()
        elif u.hostname=="fonts.googleapis.com":
            route.fulfill(status=200,content_type="text/css",body="")
        else:
            route.abort()
    with sync_playwright() as p:
        browser=p.chromium.launch()
        for locale in ("pt-BR","en"):
            labels=json.loads((ROOT/"i18n"/"locales"/locale/"covers.json").read_text())
            appearance=json.loads((ROOT/"i18n"/"locales"/locale/"ranking-detail.json").read_text())["tab_appearance"]
            for theme in ("dark","light"):
                for width,height in ((320,780),(390,844),(1440,900)):
                    prefix=f"{locale}-{theme}-{width}"
                    covers.clear()
                    ctx=browser.new_context(viewport={"width":width,"height":height},color_scheme=theme,service_workers="block")
                    ctx.route("**/*",block)
                    ctx.add_cookies([{"name":"theme","value":theme,"url":ORIGIN},{"name":"moviemux-language","value":locale,"url":ORIGIN}])
                    assert ctx.request.post(ORIGIN+"/api/login",headers={"Origin":ORIGIN},data={"email":"demo@moviemux.test","password":"fictional-test-only"}).ok
                    page=ctx.new_page()
                    errors=[]
                    page.on("pageerror",lambda e:errors.append(str(e)))
                    for kind,route in (("collection",f"/movies/collections/{COLLECTION}/settings"),("watchlist",f"/movie/watchlist/{LIST}")):
                        page.goto(ORIGIN+route,wait_until="domcontentloaded")
                        page.wait_for_function("() => Boolean(document.querySelector('#__nuxt')?.__vue_app__)")
                        page.get_by_role("button",name=appearance if kind=="collection" else labels["settings"],exact=True).click()
                        editor=page.locator(".mm-cover-editor")
                        expect(editor).to_be_visible()
                        field=editor.locator("input[type=file]")
                        expect(field).to_be_enabled()
                        field.set_input_files({"name":"synthetic.png","mimeType":"image/png","buffer":png})
                        canvas=editor.locator("canvas")
                        expect(canvas).to_be_visible()
                        assert abs(canvas.bounding_box()["width"]/canvas.bounding_box()["height"]-16/9)<0.03
                        zoom=editor.locator("input[type=range]").first
                        zoom.focus();zoom.press("ArrowRight")
                        canvas.focus();canvas.press("ArrowDown")
                        canvas.scroll_into_view_if_needed()
                        document_width=page.evaluate("document.documentElement.scrollWidth")
                        if document_width>width+2:
                            print(f"Cover overflow {prefix} {kind}",page.evaluate("""()=>Array.from(document.querySelectorAll('body *')).filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.right>innerWidth+2&&getComputedStyle(e).position!=='fixed'}).slice(0,20).map(e=>({tag:e.tagName,classes:String(e.className),right:e.getBoundingClientRect().right,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth}))"""))
                        assert document_width<=width+2,(prefix,kind,document_width,width)
                        assert editor.evaluate("e=>e.scrollWidth<=e.clientWidth+2")
                        page.screenshot(path=OUT/f"{prefix}-{kind}-crop.png",animations="disabled",full_page=True)
                        expected=Image.open(io.BytesIO(base64.b64decode(canvas.evaluate("e=>e.toDataURL('image/png')").split(",")[1]))).convert("RGB")
                        with page.expect_response(lambda r:r.request.method=="PUT" and "/api/media-cover/" in r.url) as saved:
                            editor.get_by_role("button",name=labels["save"],exact=True).click()
                        assert saved.value.status==200
                        wire=Image.open(io.BytesIO(saved.value.request.post_data_buffer)).convert("RGB")
                        assert wire.size==(960,540) and max(ImageStat.Stat(ImageChops.difference(expected,wire)).mean)<5
                        expect(editor.get_by_text(labels["saved"],exact=True)).to_be_visible()
                        expect(editor.locator(".mm-cover-existing img")).to_be_visible()
                        page.screenshot(path=OUT/f"{prefix}-{kind}-saved.png",animations="disabled",full_page=True)
                        editor.get_by_role("button",name=labels["remove"],exact=True).click()
                        editor.get_by_role("button",name=labels["remove"],exact=True).click()
                        expect(editor.get_by_text(labels["removed"],exact=True)).to_be_visible()
                        assert not errors,errors
                        records.append({"locale":locale,"theme":theme,"width":width,"kind":kind,"status":"passed"})
                    ctx.close()
        browser.close()

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("--smoke-only",action="store_true")
    options=parser.parse_args()
    proxy=ThreadingHTTPServer(("127.0.0.1",PORT+1),Proxy)
    threading.Thread(target=proxy.serve_forever,daemon=True).start()
    env={**os.environ,"HOST":"127.0.0.1","PORT":str(PORT),"QA_API_PORT":str(MOCK_PORT),"QA_WATCHLIST_INTERSECTION":"true","QA_PROGRESSION_LEVEL":"1","NUXT_API_UPSTREAM":UPSTREAM,"NUXT_SOCKET_UPSTREAM":"","NUXT_TRUSTED_ORIGINS":ORIGIN,"NUXT_PUBLIC_TURNSTILE_ENABLED":"false","NUXT_PUBLIC_COVER_IMAGES_ENABLED":"true","NUXT_PUBLIC_TMDB_IMAGE_BASE":UPSTREAM+"/t/p","NUXT_APP_SECRET":secrets.token_urlsafe(48),"NUXT_SESSION_COOKIE_SECURE":"false","NODE_ENV":"production"}
    logs=[open(OUT/name,"w") for name in ("fixture.log","app.log")]
    processes=[subprocess.Popen(["node",file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(("scripts/qa/collections-mock-api.ts",".output/server/index.mjs"),logs)]
    try:
        for _ in range(100):
            try:
                urllib.request.urlopen(ORIGIN,timeout=1).close();break
            except Exception:
                time.sleep(.2)
        else:raise RuntimeError("Synthetic Nuxt server failed to start")
        smoke()
        if not options.smoke_only:visual()
    finally:
        (OUT/"report.json").write_text(json.dumps(records,indent=2))
        proxy.shutdown();proxy.server_close()
        for proc in processes:proc.terminate()
        for proc in processes:proc.wait(timeout=15)
        for log in logs:log.close()
