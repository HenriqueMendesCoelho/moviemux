"""Synthetic real Chromium acceptance for measured independent mobile hit targets."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'qa-artifacts'/'mobile-primary-targets';OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3280';API='http://127.0.0.1:3281';HOME='/movies/collections/11111111-1111-4111-8111-111111111111'
ENV={**os.environ,'HOST':'127.0.0.1','PORT':'3280','QA_API_PORT':'3281','QA_MOVIE_COUNT':'14','QA_FRIENDSHIPS':'true','QA_RECOMMENDATIONS':'true','QA_PROGRESSION_LEVEL':'1','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_PUBLIC_TV_ENABLED':'false','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/x,'w') for x in ('api.log','app.log')]
processes=[subprocess.Popen(['node','scripts/qa/collections-mock-api.ts'],cwd=ROOT,env=ENV,stdout=logs[0],stderr=subprocess.STDOUT),
 subprocess.Popen(['node','.output/server/index.mjs'],cwd=ROOT,env=ENV,stdout=logs[1],stderr=subprocess.STDOUT)]
records=[]
def flush(): (OUT/'report.json').write_text(json.dumps(records,ensure_ascii=False,indent=2))
def await_app():
 for _ in range(100):
  try:urllib.request.urlopen(ORIGIN,timeout=1).close();return
  except Exception:time.sleep(.2)
 raise RuntimeError('Synthetic server unavailable')
def block(route):
 p=urlparse(route.request.url)
 if p.scheme in ('blob','data','about') or f'{p.scheme}://{p.netloc}' in (ORIGIN,API):route.continue_()
 elif p.hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
 else:route.abort()
def open_page(page,path,target):
 r=page.goto(ORIGIN+path,wait_until='domcontentloaded');assert r and r.ok
 page.wait_for_function("() => {const a=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(a)&&a.config.globalProperties?.$nuxt?.isHydrating!==true}",timeout=12000)
 expect(page.locator(target).first).to_be_visible()
def dimensions(locator):
 expect(locator).to_be_visible()
 x=locator.evaluate('e=>{const r=e.getBoundingClientRect();return {w:r.width,h:r.height,x:r.x,y:r.y}}')
 assert x['w']>=43.5 and x['h']>=43.5,x
 return x
def check_width(page,width):
 d=page.evaluate('({doc:document.documentElement.scrollWidth,body:document.body.scrollWidth,view:innerWidth})')
 assert d['view']==width and d['doc']<=width+1 and d['body']<=width+1,d
def shot(page,prefix,phase,width):
 check_width(page,width);page.screenshot(path=str(OUT/f'{prefix}-{phase}.png'),animations='disabled')
def get_labels(locale,name):return json.loads((ROOT/'i18n/locales'/locale/(name+'.json')).read_text())
try:
 await_app()
 with sync_playwright() as p:
  browser=p.chromium.launch()
  for locale in ('pt-BR','en'):
   shell=get_labels(locale,'shell');account=get_labels(locale,'account')
   for theme in ('dark','light'):
    for width,height in ((320,720),(370,800),(390,844),(430,932)):
     prefix=f'{locale}-{theme}-{width}';context=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,has_touch=True,is_mobile=True,device_scale_factor=1,reduced_motion='reduce',service_workers='block');context.route('**/*',block)
     context.add_cookies([{'name':'theme','value':theme,'url':ORIGIN},{'name':'moviemux-language','value':locale,'url':ORIGIN}]);page=context.new_page();page.set_default_timeout(10000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
     try:
      open_page(page,'/','input[type=email]');forgot=page.get_by_role('button',name=account['forgotPassword'],exact=True);create=page.get_by_role('button',name=account['createMyAccount'],exact=True)
      login={'forgot':dimensions(forgot),'create':dimensions(create)};create.scroll_into_view_if_needed();shot(page,prefix,'login-actions',width)
      forgot.click();expect(page.get_by_role('heading',name=account['recoverTitle'])).to_be_visible()
      recovery=dimensions(page.get_by_role('button',name=account['backLogin'],exact=True));dimensions(page.get_by_role('button',name=account['createAnAccount'],exact=True));page.get_by_role('button',name=account['backLogin'],exact=True).click()
      create.click();dimensions(page.get_by_role('button',name=account['backLogin'],exact=True));check_width(page,width)
      signed=context.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'});assert signed.ok
      open_page(page,HOME,'.mm-switcher');explore=page.get_by_role('link',name=shell['explore'],exact=True);header={'menu':dimensions(page.locator('.mm-mobile-menu')),'recommendations':dimensions(page.locator('.mm-mobile-recommendations')),'explore':dimensions(explore),'switcher':dimensions(page.locator('.mm-switcher'))}
      targets=[header[x] for x in ('menu','recommendations','explore')];assert all(a['x']>=0 and a['x']+a['w']<=width+1 for a in targets),targets
      assert all(a['x']+a['w']<=b['x']+.5 for a,b in zip(sorted(targets,key=lambda a:a['x']),sorted(targets,key=lambda a:a['x'])[1:])),targets
      assert (explore.evaluate('e=>getComputedStyle(e).fontSize')=='0px')==(width<=370)
      shot(page,prefix,'header',width)
      page.locator('.mm-switcher').click();expect(page.locator('dialog[open]')).to_be_visible();shot(page,prefix,'switcher',width);page.keyboard.press('Escape');expect(page.locator('dialog[open]')).to_have_count(0)
      page.locator('.mm-mobile-menu').click();logout=dimensions(page.get_by_role('button',name=shell['logout'],exact=True));page.get_by_role('button',name=shell['logout'],exact=True).scroll_into_view_if_needed();shot(page,prefix,'menu-actions',width);page.locator('.mm-sidebar-close').click()
      explore.click();expect(page.locator('.mm-discover-card').first).to_be_visible();check_width(page,width)
      assert not errors,errors
      records.append({'locale':locale,'theme':theme,'width':width,'login':login,'recovery':recovery,'header':header,'logout':logout,'passed':True});flush()
     except Exception as e:
      records.append({'locale':locale,'theme':theme,'width':width,'error':str(e),'passed':False});flush();page.screenshot(path=str(OUT/f'{prefix}-failure.png'));raise
     finally:context.close()
  browser.close()
finally:
 for proc in reversed(processes):
  proc.terminate()
  try:proc.wait(timeout=5)
  except subprocess.TimeoutExpired:proc.kill()
 for f in logs:f.close()
 flush()
