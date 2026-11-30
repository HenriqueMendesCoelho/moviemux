"""Native Chromium PWA acceptance: actual worker/cache/offline, synthetic localhost only."""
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

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/"qa-artifacts"/"pwa-native"
OUT.mkdir(parents=True,exist_ok=True)
ORIGIN="http://127.0.0.1:3100"
API="http://127.0.0.1:3101"
COLLECTION="11111111-1111-4111-8111-111111111111"
ENTRY="00000000-0000-4000-8000-000000000100"
HOME=f"/movies/collections/{COLLECTION}"
DETAIL=f"{HOME}/films/{ENTRY}"
ENV={**os.environ,"HOST":"127.0.0.1","PORT":"3100","QA_API_PORT":"3101","QA_MOVIE_COUNT":"35",
     "NUXT_API_UPSTREAM":API,"NUXT_SOCKET_UPSTREAM":"","NUXT_TRUSTED_ORIGINS":ORIGIN,
     "NUXT_PUBLIC_TURNSTILE_ENABLED":"false","NUXT_PUBLIC_LEGACY_FILM_HANDOFF_ENABLED":"true",
     "NUXT_PUBLIC_RANKING_TMDB_PICKER_ENABLED":"true","NUXT_PUBLIC_TMDB_IMAGE_BASE":API+"/t/p",
     "NUXT_APP_SECRET":secrets.token_urlsafe(48),"NUXT_SESSION_COOKIE_SECURE":"false","NODE_ENV":"production"}
logs=[open(OUT/"fixture.log","w"),open(OUT/"app.log","w")]
processes=[subprocess.Popen(["node","scripts/qa/collections-mock-api.ts"],cwd=ROOT,env=ENV,stdout=logs[0],stderr=subprocess.STDOUT),
           subprocess.Popen(["node",".output/server/index.mjs"],cwd=ROOT,env=ENV,stdout=logs[1],stderr=subprocess.STDOUT)]
report=[]

def ready():
    for _ in range(150):
        try:
            with urllib.request.urlopen(ORIGIN,timeout=1) as r:
                if r.status==200:return
        except Exception:time.sleep(.2)
    raise RuntimeError("Synthetic server did not start")

def local_only(route):
    url=urlparse(route.request.url)
    if url.scheme in ("data","blob","about") or (url.hostname=="127.0.0.1" and url.port in (3100,3101)):
        route.continue_()
    elif url.hostname=="fonts.googleapis.com":route.fulfill(status=200,content_type="text/css",body="")
    else:route.abort()

def ensure_control(page):
    page.wait_for_function("""async () => {
      const registration=await navigator.serviceWorker?.getRegistration();
      return !!registration?.active && registration.active.state==='activated';
    }""",timeout=20000)
    if not page.evaluate("!!navigator.serviceWorker.controller"):
        page.reload(wait_until="domcontentloaded")
    page.wait_for_function("navigator.serviceWorker.controller?.state === 'activated'",timeout=20000)
    page.wait_for_function("""async () => {
      const registration=await navigator.serviceWorker.getRegistration();
      return registration?.active?.state==='activated';
    }""",timeout=20000)
    scope=page.evaluate("""async () => {
      const registration=await navigator.serviceWorker.ready;
      return {scope:registration.scope,script:navigator.serviceWorker.controller.scriptURL,state:registration.active.state};
    }""")
    assert scope=={"scope":ORIGIN+"/","script":ORIGIN+"/sw.js","state":"activated"},scope
    return scope

def cache_inventory(page):
    result=page.evaluate("""async () => {
      const names=await caches.keys(), entries=[];
      const unrelated=await (await caches.open('qa-unrelated-cache')).match('/qa-static-marker');
      const unrelatedPreserved=!!unrelated && (await unrelated.text())==='synthetic unrelated cache';
      for (const name of names) {
        if(name==='qa-unrelated-cache')continue;
        const cache=await caches.open(name);
        for (const request of await cache.keys()) {
          const u=new URL(request.url);
          const offline=u.pathname==='/offline.html';
          const cached=offline?await (await cache.match(request)).text():'';
          entries.push({origin:u.origin,path:u.pathname,queryKeys:[...u.searchParams.keys()],
            offlineGeneric:!offline || (cached.includes('Um intervalo na sessão') && !cached.includes('Conta de demonstração') && !cached.includes('Cinema com amigos'))});
        }
      }
      return {names,entries,unrelatedPreserved};
    }""")
    entries=result["entries"]
    assert entries and any(e["path"]=="/offline.html" for e in entries),result
    assert result["unrelatedPreserved"],"Unrelated fixture cache must remain untouched."
    static_suffixes=(".js",".css",".png",".svg",".webp",".ico",".woff2")
    for item in entries:
        path=item["path"]
        public_build_json=path.startswith("/_nuxt/builds/") and path.endswith(".json")
        assert item["origin"]==ORIGIN and (path in ("/offline.html","/manifest.json") or path.endswith(static_suffixes) or public_build_json),item
        assert path!="/offline",item
        assert item["offlineGeneric"],item
        assert not path.startswith(("/api/","/movies/collections","/profile","/adm","/movie/discover")),item
        assert all(k=="__WB_REVISION__" for k in item["queryKeys"]),item
    return {"cacheNames":result["names"],"entryCount":len(entries),
            "offline":any(e["path"]=="/offline.html" for e in entries),
            "privateEntries":0,"unrelatedPreserved":result["unrelatedPreserved"]}

def seed_obsolete_alias(page):
    # Synthetic marker only, in the historic scoped cache. No real private data.
    page.evaluate("""async () => {
      const cache=await caches.open('workbox-precache-v2-'+location.origin+'/');
      await cache.put('/offline?__WB_REVISION__=obsolete-fixture',new Response('synthetic obsolete marker'));
      const unrelated=await caches.open('qa-unrelated-cache');
      await unrelated.put('/qa-static-marker',new Response('synthetic unrelated cache'));
    }""")
def wait_for_cleanup(page):
    page.wait_for_function("""async () => {
      const name='workbox-precache-v2-'+location.origin+'/';
      const keys=await (await caches.open(name)).keys();
      return keys.every(request=>new URL(request.url).pathname!=='/offline');
    }""",timeout=20000)
def check_manifest(page,context):
    expect(page.locator('link[rel="manifest"]')).to_have_attribute("href","/manifest.json")
    response=context.request.get(ORIGIN+"/manifest.json")
    assert response.ok,response.status
    manifest=response.json()
    assert manifest["display"]=="standalone" and manifest["scope"]=="/" and manifest["start_url"]=="/" and manifest["id"]=="/"
    assert manifest["theme_color"]=="#00f6ff"
    icons=[]
    for icon in manifest["icons"]:
        icon_url=ORIGIN+"/"+icon["src"].lstrip("/")
        response=context.request.get(icon_url)
        assert response.ok and response.headers.get("content-type","").startswith("image/png"),icon
        dimensions=page.evaluate("""url=>new Promise((resolve,reject)=>{
          const img=new Image();img.onload=()=>resolve([img.naturalWidth,img.naturalHeight]);img.onerror=reject;img.src=url;
        })""",icon_url)
        expected=[int(v) for v in icon["sizes"].split("x")]
        assert dimensions==expected,(icon,dimensions)
        icons.append({"size":icon["sizes"],"dimensions":dimensions})
    assert {"192x192","512x512"}.issubset({i["size"] for i in icons})
    cdp=context.new_cdp_session(page)
    diagnostics={}
    try:
        browser_manifest=cdp.send("Page.getAppManifest")
        diagnostics["manifestURL"]=browser_manifest.get("url")
        diagnostics["manifestErrors"]=browser_manifest.get("errors",[])
        assert not any(e.get("critical") for e in diagnostics["manifestErrors"]),diagnostics
    except Exception as error:
        # Manifest HTTP/DOM/icon validation above is authoritative even if the
        # headless CDP diagnostics command is not available.
        if isinstance(error,AssertionError):raise
        diagnostics["manifestDiagnostics"]="not supported in this runner"
    try:
        diagnostics["installability"]=cdp.send("Page.getInstallabilityErrors").get("installabilityErrors",[])
    except Exception:
        diagnostics["installability"]="headless diagnostics unavailable"
    cdp.detach()
    return {"display":manifest["display"],"scope":manifest["scope"],"start_url":manifest["start_url"],"icons":icons,"diagnostics":diagnostics}

def check_offline(page,context,locale,theme,suffix):
    context.set_offline(True)
    assert not page.evaluate("navigator.onLine")
    response=page.goto(ORIGIN+DETAIL,wait_until="domcontentloaded",timeout=20000)
    assert response is not None and response.ok and response.from_service_worker
    expected="An intermission." if locale=="en" else "Um intervalo na sessão."
    expect(page.locator("h1")).to_have_text(expected)
    expect(page.locator("html")).to_have_attribute("lang",locale)
    expect(page.locator("html")).to_have_attribute("data-theme",theme)
    expect(page.locator('main img')).to_be_visible()
    page.wait_for_function("document.querySelector('main img')?.complete && document.querySelector('main img').naturalWidth===192")
    assert not page.locator(".mm-film-average").count() and not page.locator(".mm-app-shell").count()
    assert "Cinema com amigos" not in page.content() and "Conta de demonstração" not in page.content()
    api=page.evaluate("""async () => {
      try {const response=await fetch('/api/_auth/session');return {available:response.ok,status:response.status}}
      catch {return {available:false}}
    }""")
    assert not api["available"],api
    page.keyboard.press("Tab")
    expect(page.locator("main a")).to_be_focused()
    focus=page.locator("main a").evaluate("""el=>({visible:el.matches(':focus-visible'),
      outline:getComputedStyle(el).outlineWidth,offset:getComputedStyle(el).outlineOffset})""")
    assert focus["visible"],focus
    page.screenshot(path=str(OUT/(suffix+".png")))
    return {"fallback":expected,"theme":theme,"apiAvailableOffline":False,"focus":focus,"cache":cache_inventory(page)}

try:
    ready()
    with sync_playwright() as playwright:
        # Chromium is real; mobile contexts emulate viewport/touch, not a physical device.
        browser=playwright.chromium.launch(args=["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1"])
        for theme,locale,width in (("dark","pt-BR",1440),("light","en",1440),("dark","en",390),("light","pt-BR",390)):
            suffix=f"{locale}-{theme}-{width}"
            context=browser.new_context(viewport={"width":width,"height":844 if width==390 else 900},
                color_scheme=theme,service_workers="allow",is_mobile=width==390,has_touch=width==390,
                device_scale_factor=2 if width==390 else 1,reduced_motion="reduce")
            context.route("**/*",local_only)
            context.add_cookies([{"name":"moviemux-language","value":locale,"url":ORIGIN},
                                 {"name":"theme","value":theme,"url":ORIGIN}])
            page=context.new_page()
            page.set_default_timeout(15000)
            try:
                # Start from a public static page without any registered worker,
                # seed the historic alias and an unrelated cache, then install.
                page.goto(ORIGIN+"/offline.html",wait_until="domcontentloaded")
                seed_obsolete_alias(page)
                login=context.request.post(ORIGIN+"/api/login",headers={"Origin":ORIGIN,"Content-Type":"application/json"},
                    data={"email":"demo@moviemux.test","password":"fictional-test-only"})
                assert login.ok
                csrf=login.json().get("csrfToken")
                assert isinstance(csrf,str) and csrf
                page.goto(ORIGIN+HOME,wait_until="domcontentloaded")
                expect(page.locator(".mm-poster-grid .mm-poster-card").first).to_be_visible()
                worker=ensure_control(page)
                wait_for_cleanup(page)
                cache_inventory(page)
                # Independent startup cleanup: re-seed obsolete marker after
                # activation, reload current app, and confirm the client purges.
                seed_obsolete_alias(page)
                page.reload(wait_until="domcontentloaded")
                expect(page.locator(".mm-poster-grid .mm-poster-card").first).to_be_visible()
                wait_for_cleanup(page)
                alias=context.request.get(ORIGIN+"/offline",max_redirects=0)
                assert alias.status==302 and urlparse(alias.headers["location"]).path=="/offline.html"
                manifest=check_manifest(page,context)
                page.goto(ORIGIN+DETAIL,wait_until="domcontentloaded")
                expect(page.locator(".mm-film-average")).to_be_visible()
                expect(page.locator(".mm-own-rating")).to_be_visible()
                page.wait_for_function("!!navigator.serviceWorker.controller")
                # Prime actual online session read, then prove it is not available from a worker cache.
                session=page.evaluate("""async()=>{const r=await fetch('/api/_auth/session');return {ok:r.ok,policy:r.headers.get('cache-control')}}""")
                assert session["ok"] and "no-store" in session["policy"],session
                page.screenshot(path=str(OUT/(suffix+"-online.png")))
                online_cache=cache_inventory(page)
                offline=check_offline(page,context,locale,theme,suffix+"-offline")
                context.set_offline(False)
                assert page.evaluate("navigator.onLine")
                page.reload(wait_until="domcontentloaded")
                expect(page.locator(".mm-film-average")).to_be_visible()
                page.screenshot(path=str(OUT/(suffix+"-reconnected.png")))
                logout=context.request.post(ORIGIN+"/api/logout",headers={"Origin":ORIGIN,"x-csrf-token":csrf})
                assert logout.ok
                page.goto(ORIGIN+DETAIL,wait_until="domcontentloaded")
                expect(page.locator('input[type="email"]').first).to_be_visible()
                assert not page.locator(".mm-film-average").count()
                assert page.evaluate("!!navigator.serviceWorker.controller")
                after_logout=check_offline(page,context,locale,theme,suffix+"-logout-offline")
                result={"locale":locale,"theme":theme,"width":width,"mobileViewportEmulation":width==390,
                    "worker":worker,"manifest":manifest,"obsoleteAliasRemoved":True,"legacyAliasRedirectSafe":True,
                    "onlineCache":online_cache,"offline":offline,
                    "reconnected":True,"logoutOffline":after_logout,"nativeOSInstall":"not tested"}
                report.append(result)
                print(json.dumps(result,ensure_ascii=False),flush=True)
            except Exception:
                page.screenshot(path=str(OUT/(suffix+"-failure.png")),full_page=True)
                raise
            finally:
                context.close()
        browser.close()
finally:
    (OUT/"report.json").write_text(json.dumps(report,ensure_ascii=False,indent=2))
    for process in reversed(processes):
        process.terminate()
        process.wait(timeout=10)
    for log in logs:log.close()
