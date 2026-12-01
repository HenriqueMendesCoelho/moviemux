"""Read-only, exact deployed app and deterministic loopback fixture; no production."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'qa-artifacts'/'mobile-ux';OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3280';API='http://127.0.0.1:3281'
HOME='/movies/collections/11111111-1111-4111-8111-111111111111'
DETAIL=HOME+'/films/00000000-0000-4000-8000-000000000100'
ROUTES=[
 ('directory','/movies/collections','.mm-ranking-card'),
 ('collection',HOME,'.mm-poster-card'),
 ('film',DETAIL,'.mm-own-rating'),
 ('rounds','/movies/collections/22222222-2222-4222-8222-222222222222/films/00000000-0000-4000-8000-000000000100','.mm-round-choice'),
 ('statistics',HOME+'/statistics','.mm-stats-grid'),
 ('settings',HOME+'/settings','#collection-name'),
 ('add',HOME+'/add','.mm-catalog-search'),
 ('discover','/movie/discover','.mm-discover-card'),
 ('watchlists','/movie/watchlist','.mm-list-card'),
 ('watchlist','/movie/watchlist/list-1','.mm-search-input'),
 ('profile','/profile','.xp-profile'),
 ('admin','/adm','.mm-administration-tabs'),
 ('friends','/friends','.mm-friend-card'),
 ('recommendations','/recommendations','.mm-recommendation-card'),
]
ENV={**os.environ,'HOST':'127.0.0.1','PORT':'3280','QA_API_PORT':'3281',
 'QA_MOVIE_COUNT':'35','QA_LONG_TITLES':'true','QA_FRIENDSHIPS':'true','QA_RECOMMENDATIONS':'true',
 'QA_PROGRESSION_LEVEL':'1','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'',
 'NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false',
 'NUXT_PUBLIC_RANKING_TMDB_PICKER_ENABLED':'true','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p',
 'NUXT_PUBLIC_TV_ENABLED':'false','NUXT_APP_SECRET':secrets.token_urlsafe(48),
 'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/x,'w') for x in ('api.log','app.log')]
processes=[subprocess.Popen(['node','scripts/qa/collections-mock-api.ts'],cwd=ROOT,env=ENV,stdout=logs[0],stderr=subprocess.STDOUT),
 subprocess.Popen(['node','.output/server/index.mjs'],cwd=ROOT,env=ENV,stdout=logs[1],stderr=subprocess.STDOUT)]
records=[]
def flush(): (OUT/'report.json').write_text(json.dumps(records,ensure_ascii=False,indent=2))
def await_app():
 for _ in range(100):
  try:
   urllib.request.urlopen(ORIGIN,timeout=1).close();return
  except Exception:time.sleep(.2)
 raise RuntimeError('Synthetic server unavailable')
def block(route):
 p=urlparse(route.request.url)
 if p.scheme in ('blob','data','about') or f'{p.scheme}://{p.netloc}' in (ORIGIN,API): route.continue_()
 elif p.hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
 else:route.abort()
def hydrate(page):
 page.wait_for_function("() => {const a=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(a)&&a.config.globalProperties?.$nuxt?.isHydrating!==true}",timeout=12000)
def snap(page,name,theme,width,errors):
 page.evaluate('document.fonts.ready')
 page.wait_for_timeout(180)
 prefix=f'{theme}-{width}-{name}'
 page.screenshot(path=str(OUT/f'{prefix}.png'),full_page=False,animations='disabled')
 geometry=page.evaluate(r"""() => {
 const num=x=>Math.round(x*10)/10, W=innerWidth,H=innerHeight;
 const visible=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility==='visible'&&s.display!=='none'&&s.opacity!=='0'&&e.getClientRects().length>0};
 const label=e=>(e.getAttribute('aria-label')||e.getAttribute('title')||e.innerText||e.getAttribute('name')||'').trim().replace(/\s+/g,' ').slice(0,90);
 const desc=e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return{tag:e.tagName.toLowerCase(),cls:String(e.className||'').slice(0,130),label:label(e),x:num(r.x),y:num(r.y),w:num(r.width),h:num(r.height),scroll:e.scrollWidth,client:e.clientWidth,whiteSpace:s.whiteSpace,overflow:s.overflowX,pointer:s.pointerEvents,inViewport:r.bottom>0&&r.top<H}};
 const activeDialog=document.querySelector('dialog[open]'), root=activeDialog||document;
 const controls=[...root.querySelectorAll('button,a[href],input,select,textarea,[role=button],[role=tab]')].filter(visible).map(desc)
 const bw=document.body.scrollWidth,dw=document.documentElement.scrollWidth;
 const clipped=controls.filter(x=>x.client>0&&x.scroll>x.client+2&&x.tag!=='input'&&x.tag!=='textarea');
 const narrow=controls.filter(x=>x.w<43.5||x.h<43.5);
 const overs=[...root.querySelectorAll('main *,dialog[open] *')].filter(visible).map(e=>({e,d:desc(e)})).filter(({e,d})=>(d.x < -2||d.x+d.w>W+2)&&!e.closest('[aria-hidden=true]')&&!e.closest('.mm-recent-strip')&&d.w>5).slice(0,60).map(x=>x.d);
 const surfaces=[...document.querySelectorAll('.mm-topbar,.mm-browse-toolbar,.mm-sidebar.is-open,dialog[open],.mm-fab-panel')].filter(visible).map(e=>{const s=getComputedStyle(e),p=getComputedStyle(e,'::before');return{...desc(e),bg:s.backgroundColor,blur:s.backdropFilter,pseudoBg:p.backgroundColor,pseudoBlur:p.backdropFilter}})
 return{width:W,height:H,doc:dw,body:bw,scrollY:scrollY,small:narrow,clipped,overs,surfaces,count:controls.length}
 }""")
 records.append({'name':name,'theme':theme,'width':width,'path':urlparse(page.url).path,'geometry':geometry,'errors':list(errors)})
 flush()
 print(theme,width,name,'overflow',geometry['doc']-width,'small',len(geometry['small']),'clipped',len(geometry['clipped']),flush=True)
def error(page,name,theme,width,exc):
 records.append({'name':name,'theme':theme,'width':width,'error':str(exc)[:1000],'path':urlparse(page.url).path})
 try:page.screenshot(path=str(OUT/f'{theme}-{width}-{name}-error.png'))
 except Exception:pass
 flush()
def open_route(page,path,selector):
 r=page.goto(ORIGIN+path,wait_until='domcontentloaded',timeout=15000);assert r and r.ok
 hydrate(page);page.locator(selector).first.wait_for(state='visible',timeout=7000)
 page.evaluate('scrollTo(0,0)')
def overlay(page,name,theme,width,errors,trigger,expected):
 try:
  page.locator(trigger).first.click(timeout=5000)
  page.locator(expected).first.wait_for(state='visible',timeout=5000)
  snap(page,name,theme,width,errors)
 except Exception as e:error(page,name,theme,width,e)
try:
 await_app()
 with sync_playwright() as p:
  browser=p.chromium.launch()
  for theme in ('dark','light'):
   for width,height in ((320,720),(390,844),(430,932)):
    context=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,has_touch=True,is_mobile=True,device_scale_factor=1,reduced_motion='reduce',service_workers='block')
    context.route('**/*',block);context.add_cookies([{'name':'theme','value':theme,'url':ORIGIN},{'name':'moviemux-language','value':'pt-BR','url':ORIGIN}])
    page=context.new_page();page.set_default_timeout(7000);errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    try:
     open_route(page,'/','input[type=email]');snap(page,'login',theme,width,errors)
    except Exception as e:error(page,'login',theme,width,e)
    login=context.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'});assert login.ok
    for name,path,target in ROUTES:
     errors.clear()
     try:
      open_route(page,path,target);snap(page,name,theme,width,errors)
      if name in ('collection','film','watchlist','profile','settings','admin'):
       page.evaluate('scrollTo(0,Math.min(innerHeight*.8,document.documentElement.scrollHeight-innerHeight))');snap(page,name+'-scroll',theme,width,errors)
       page.evaluate('scrollTo(0,0)')
      if name=='collection':
       overlay(page,'mobile-navigation',theme,width,errors,'.mm-mobile-menu','.mm-sidebar.is-open')
       page.locator('.mm-sidebar-close').click(timeout=3000)
       page.evaluate('scrollTo(0,document.documentElement.scrollHeight)');page.wait_for_timeout(200)
       if page.locator('.mm-fab-trigger').is_visible():overlay(page,'floating-menu',theme,width,errors,'.mm-fab-trigger','.mm-fab-panel')
      if name=='film':
       overlay(page,'rating-dialog',theme,width,errors,'.mm-own-rating .mm-btn-primary, .mm-own-rating .mm-button-primary','dialog[open]')
      if name=='settings':
       tab=page.locator('.mm-settings-tabs button').nth(1);tab.click();snap(page,'settings-members',theme,width,errors)
      if name=='discover':
       open_route(page,'/movie/discover?movie=100','dialog.mm-summary-dialog');snap(page,'discover-dialog',theme,width,errors)
      if name=='admin':
       account=json.loads((ROOT/'i18n/locales/pt-BR/account.json').read_text());page.get_by_role('button',name=account['allUsers'],exact=True).click();page.locator('table.mm-data-table tbody tr').first.wait_for(state='visible');snap(page,'admin-users',theme,width,errors)
      if name=='profile':
       page.get_by_role('button',name='Meus dados',exact=True).click(timeout=3000);snap(page,'profile-data',theme,width,errors)
     except Exception as e:error(page,name,theme,width,e)
    context.close()
  browser.close()
finally:
 for proc in reversed(processes):
  proc.terminate()
  try:proc.wait(timeout=5)
  except subprocess.TimeoutExpired:proc.kill()
 for f in logs:f.close()
 flush()
