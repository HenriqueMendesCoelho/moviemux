"""Real Chromium QA against a fictional local fixture. No production/network calls."""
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
OUT=ROOT/"qa-artifacts"/"rating-batch"
OUT.mkdir(parents=True,exist_ok=True)
APP_PORT=3190
API_PORT=3191
ORIGIN=f"http://127.0.0.1:{APP_PORT}"
API=f"http://127.0.0.1:{API_PORT}"
DEST="11111111-1111-4111-8111-111111111111"
env={**os.environ,"HOST":"127.0.0.1","PORT":str(APP_PORT),"QA_API_PORT":str(API_PORT),"NUXT_API_UPSTREAM":API,"NUXT_SOCKET_UPSTREAM":"","NUXT_TRUSTED_ORIGINS":ORIGIN,"NUXT_PUBLIC_TURNSTILE_ENABLED":"false","NUXT_APP_SECRET":secrets.token_urlsafe(48),"NUXT_SESSION_COOKIE_SECURE":"false","NODE_ENV":"production"}
logs=[open(OUT/"fixture.log","w"),open(OUT/"app.log","w")]
processes=[
 subprocess.Popen(["node","scripts/qa/rating-batch-mock-api.ts"],cwd=ROOT,env=env,stdout=logs[0],stderr=subprocess.STDOUT),
 subprocess.Popen(["node",".output/server/index.mjs"],cwd=ROOT,env=env,stdout=logs[1],stderr=subprocess.STDOUT)
]
results=[]
def ready():
 for _ in range(150):
  try:
   with urllib.request.urlopen(ORIGIN,timeout=1) as res:
    if res.status==200:return
  except Exception:time.sleep(.2)
 raise RuntimeError("Fixture-backed app was not ready")
def network(route):
 url=urlparse(route.request.url)
 if url.scheme in ("blob","data","about") or (url.hostname=="127.0.0.1" and url.port in (APP_PORT,API_PORT)):route.continue_()
 elif url.hostname=="fonts.googleapis.com":route.fulfill(status=200,content_type="text/css",body="")
 else:route.abort()
def capture(page,name):
 page.evaluate("document.fonts.ready")
 page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
 page.screenshot(path=str(OUT/name),full_page=True,animations="disabled")
def choose(page,scope,index,label=None):
 trigger=scope.get_by_role("combobox").nth(index)
 expect(trigger).to_be_enabled(timeout=12000)
 trigger.click()
 expect(trigger).to_have_attribute("aria-expanded","true",timeout=5000)
 option=scope.get_by_role("option")
 target=option.filter(has_text=label).first if label else option.first
 try:
  target.click(timeout=6000)
 except Exception:
  print("Select diagnostic",page.evaluate("""() => ({
    expanded:[...document.querySelectorAll('[role=combobox]')].map(x=>({text:x.textContent,expanded:x.getAttribute('aria-expanded'),rect:x.getBoundingClientRect().toJSON()})),
    panels:[...document.querySelectorAll('.mm-select-panel')].map(x=>({text:x.textContent,rect:x.getBoundingClientRect().toJSON(),display:getComputedStyle(x).display,visibility:getComputedStyle(x).visibility,maxHeight:getComputedStyle(x).maxHeight,opacity:getComputedStyle(x).opacity,html:x.outerHTML.slice(0,1500)})),
    viewport:{w:innerWidth,h:innerHeight,visualW:visualViewport?.width,visualH:visualViewport?.height},
    active:document.activeElement?.outerHTML?.slice(0,500)
  })"""),flush=True)
  page.screenshot(path=str(OUT/"select-diagnostic.png"),full_page=True,animations="disabled")
  raise
def count():
 with urllib.request.urlopen(API+"/qa/count") as res:return json.load(res)["apply_count"]
try:
 ready()
 with sync_playwright() as p:
  browser=p.chromium.launch()
  for locale in ("pt-BR","en"):
   messages=json.loads((ROOT/"i18n/locales"/locale/"ranking-rating-copy.json").read_text())["batch"]
   for theme in ("dark","light"):
    for width in (1440,320,390):
     urllib.request.urlopen(API+"/qa/reset").close()
     ctx=browser.new_context(viewport={"width":width,"height":900 if width==1440 else 844},color_scheme=theme,service_workers="block",reduced_motion="reduce")
     ctx.route("**/*",network)
     ctx.add_cookies([{"name":"theme","value":theme,"url":ORIGIN},{"name":"moviemux-language","value":locale,"url":ORIGIN}])
     login=ctx.request.post(ORIGIN+"/api/login",headers={"Origin":ORIGIN},data={"email":"demo@moviemux.test","password":"fictional-test-only"})
     assert login.ok,login.status
     page=ctx.new_page();errors=[];page.on("pageerror",lambda e:errors.append(str(e)))
     page.goto(ORIGIN+"/movies/collections/"+DEST+"/rating-copy",wait_until="domcontentloaded")
     expect(page.get_by_role("heading",name=messages["title"])).to_be_visible()
     page.wait_for_function("Boolean(document.querySelector('#__nuxt')?.__vue_app__)")
     scope=page.get_by_role("heading",name=messages["stepOne"],exact=True).locator("..")
     expect(scope.get_by_role("combobox")).to_have_count(1)
     page.wait_for_function("document.documentElement.dataset.theme === "+json.dumps(theme))
     choose(page,scope,0,"Cineminha oficial")
     expect(scope.get_by_role("combobox")).to_have_count(2)
     choose(page,scope,1,"Além do horizonte")
     expect(scope.get_by_role("combobox")).to_have_count(4)
     choose(page,scope,2);choose(page,scope,3)
     page.get_by_role("button",name=messages["addMapping"],exact=True).click()
     choose(page,scope,1,"A última órbita")
     choose(page,scope,2);choose(page,scope,3)
     page.get_by_role("button",name=messages["addMapping"],exact=True).click()
     page.get_by_role("button",name=messages["preview"],exact=True).click()
     expect(page.get_by_text(messages["status_DESTINATION_EXISTS"],exact=True)).to_be_visible()
     expect(page.get_by_text(messages["status_READY"].format(score=8),exact=True)).to_be_visible()
     page.get_by_role("button",name=messages["selectReady"].format(count=1),exact=True).click()
     page.get_by_role("button",name=messages["prepare"].format(count=1),exact=True).click()
     confirm=page.get_by_role("button",name=messages["apply"].format(count=1),exact=True)
     expect(confirm).to_be_visible()
     assert count()==0
     prefix=f"{locale}-{theme}-{width}"
     capture(page,prefix+"-confirm.png")
     geometry=page.evaluate("() => ({doc:document.documentElement.scrollWidth,body:document.body.scrollWidth})")
     assert geometry["doc"]<=width+2 and geometry["body"]<=width+2,geometry
     status_color=page.locator(".rating-batch-ready").evaluate("(el) => getComputedStyle(el).color")
     score_color=page.locator(".rating-batch-score").evaluate("(el) => getComputedStyle(el).color")
     expected_color="rgb(0, 108, 120)" if theme=="light" else "rgb(0, 246, 255)"
     assert status_color==score_color==expected_color,(theme,status_color,score_color)
     copy_widths=page.locator(".rating-batch-row-copy").evaluate_all("(els) => els.map(el => el.clientWidth)")
     assert all(w>=180 for w in copy_widths),copy_widths
     confirm.click()
     expect(page.get_by_text(messages["copiedBatch"].format(count=1),exact=True)).to_be_visible()
     assert count()==1
     capture(page,prefix+"-success.png")
     assert not errors,errors
     results.append({"locale":locale,"theme":theme,"width":width,"geometry":geometry,"appliedOnce":True})
     print(prefix,"PASS",flush=True);ctx.close()
  browser.close()
finally:
 (OUT/"report.json").write_text(json.dumps(results,indent=2))
 for process in processes:process.terminate()
 for process in processes:
  try:process.wait(timeout=10)
  except subprocess.TimeoutExpired:process.kill()
 for log in logs:log.close()
