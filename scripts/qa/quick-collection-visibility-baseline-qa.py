"""Capture the former exact build's three-row clipping with local Chromium and synthetic data."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ROOT=Path(os.environ['QA_QUICK_BASELINE_ROOT']).resolve()
OUT=Path(os.environ['QA_QUICK_BASELINE_OUT']).resolve();OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3300';API='http://127.0.0.1:3301'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3300','QA_API_PORT':'3301','QA_MOVIE_COUNT':'14','QA_QUICK_COLLECTION_ADD':'true','QA_PROGRESSION_LEVEL':'1','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_PUBLIC_RANKING_TMDB_PICKER_ENABLED':'true','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{name}.log','w') for name in ('api','app')]
processes=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
def external(url):
    u=urlparse(url)
    return f'{u.scheme}://{u.netloc}' not in (ORIGIN,API,'ws://127.0.0.1:3300') and u.scheme not in ('blob','about','data')
def block(route):
    if urlparse(route.request.url).hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
    else:route.abort()
try:
    for _ in range(150):
        try:urllib.request.urlopen(ORIGIN,timeout=1).close();break
        except Exception:time.sleep(.2)
    else:raise RuntimeError('Synthetic baseline unavailable')
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get('QA_CHROMIUM_EXECUTABLE') or None)
        ctx=browser.new_context(viewport={'width':320,'height':720},has_touch=True,color_scheme='dark',service_workers='block',reduced_motion='reduce')
        ctx.route(external,block);ctx.add_cookies([{'name':'moviemux-language','value':'en','url':ORIGIN},{'name':'theme','value':'dark','url':ORIGIN}])
        assert ctx.request.post(API+'/qa/quick-collection/reset').status==204
        assert ctx.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}).ok
        page=ctx.new_page();page.set_default_timeout(15000)
        page.goto(ORIGIN+'/movie/discover',wait_until='domcontentloaded')
        page.wait_for_function("() => {const a=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(a)&&a.config.globalProperties?.$nuxt?.isHydrating!==true}")
        card=page.locator('.mm-discover-card:has(a[href="/movie/discover?movie=102"])').first;expect(card).to_be_visible()
        card.locator('.mm-context-trigger').click()
        page.locator('[role=menu]').get_by_role('menuitem',name='Add to collection',exact=True).click()
        d=page.locator('dialog[open].mm-quick-collection-add');expect(d.locator('.mm-quick-destination')).to_have_count(3)
        d.locator('.mm-quick-destination').filter(has_text='QA Sem avaliar').locator('input').check()
        expect(d.locator('.mm-quick-destination.selected')).to_have_count(1)
        d.locator('.mm-quick-form-actions').scroll_into_view_if_needed()
        geometry=d.evaluate("""el=>{const list=el.querySelector('.mm-quick-destinations'),row=list.querySelector('.mm-quick-destination.selected'),a=list.getBoundingClientRect(),b=row.getBoundingClientRect();return {listHeight:list.clientHeight,listScrollHeight:list.scrollHeight,listScrollTop:list.scrollTop,selectedBottom:b.bottom,listBottom:a.top+list.clientTop+list.clientHeight,clippedBottom:Math.max(0,b.bottom-(a.top+list.clientTop+list.clientHeight))}}""")
        (OUT/'report.json').write_text(json.dumps(geometry,indent=2))
        page.screenshot(path=OUT/'en-dark-320-before-viewport.png',animations='disabled')
        d.screenshot(path=OUT/'en-dark-320-before-modal.png',animations='disabled')
        assert geometry['clippedBottom']>0,geometry
        ctx.close();browser.close()
finally:
    for process in processes:process.terminate()
    for process in processes:
        try:process.wait(timeout=10)
        except subprocess.TimeoutExpired:process.kill()
    for log in logs:log.close()
