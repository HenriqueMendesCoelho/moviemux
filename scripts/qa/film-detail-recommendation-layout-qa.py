"""Synthetic, read-only browser check of the collection film action grouping."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[2]; OUT=ROOT/'qa-artifacts'/'film-detail-recommendation-layout'; OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3310'; API='http://127.0.0.1:3311'
FILM='/movies/collections/11111111-1111-4111-8111-111111111111/films/00000000-0000-4000-8000-000000000100'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3310','QA_API_PORT':'3311','QA_MOVIE_COUNT':'14','QA_RECOMMENDATIONS':'true','QA_PROGRESSION_LEVEL':'1','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{name}.log','w') for name in ('api','app')]
processes=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
results=[]
def external(url):
    u=urlparse(url)
    return f'{u.scheme}://{u.netloc}' not in (ORIGIN,API,'ws://127.0.0.1:3310') and u.scheme not in ('blob','about','data')
def block(route):
    if urlparse(route.request.url).hostname=='fonts.googleapis.com': route.fulfill(status=200,content_type='text/css',body='')
    else: route.abort()
try:
    for _ in range(150):
        try: urllib.request.urlopen(ORIGIN,timeout=1).close(); break
        except Exception: time.sleep(.2)
    else: raise RuntimeError('Synthetic app unavailable')
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get('QA_CHROMIUM_EXECUTABLE') or None)
        for locale in ('pt-BR','en'):
            labels=json.loads((ROOT/'i18n'/'locales'/locale/'recommendations.json').read_text())
            for theme in ('dark','light'):
                for width,height in ((320,720),(390,844),(430,932),(1440,900)):
                    prefix=f'{locale}-{theme}-{width}'
                    ctx=browser.new_context(viewport={'width':width,'height':height},has_touch=width<600,color_scheme=theme,service_workers='block',reduced_motion='reduce')
                    ctx.route(external,block)
                    ctx.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}])
                    assert ctx.request.post(API+'/qa/recommendations/reset').status==204
                    assert ctx.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}).ok
                    page=ctx.new_page(); page.set_default_timeout(15000); errors=[]; writes=[]
                    page.on('pageerror',lambda e:errors.append(str(e)))
                    page.on('request',lambda r:writes.append(r.url) if urlparse(r.url).path.startswith('/api/recommendations') and r.method!='GET' else None)
                    # No future badge artwork in screenshots. Only fictional recipients; keep identity and remove decorative optional badge.
                    def recipients(route):
                        r=route.fetch(); data=r.json()
                        for item in data['items']: item['progression_badge']=None
                        route.fulfill(response=r,json=data)
                    page.route(ORIGIN+'/api/recommendations/recipients*',recipients)
                    try:
                        page.goto(ORIGIN+FILM,wait_until='domcontentloaded')
                        page.wait_for_function("() => {const a=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(a)&&a.config.globalProperties?.$nuxt?.isHydrating!==true}")
                        expect(page.locator('html')).to_have_attribute('data-theme',theme)
                        hero=page.locator('.mm-movie-readonly.mm-movie-editor'); expect(hero).to_be_visible()
                        row=hero.locator('.mm-movie-links'); expect(row).to_be_visible()
                        button=row.get_by_role('button',name=labels['recommend'],exact=True)
                        expect(button).to_be_visible(); expect(page.locator('.mm-recommend-media')).to_have_count(1)
                        expect(row.locator('a[href*="themoviedb.org"]')).to_be_visible(); expect(row.locator('a[href*="imdb.com"]')).to_be_visible()
                        row.scroll_into_view_if_needed()
                        geom=row.evaluate("""el=>{const rect=e=>e.getBoundingClientRect(),r=rect(el),h=rect(el.closest('.mm-movie-editor')),controls=Array.from(el.querySelectorAll(':scope > .mm-button')),items=controls.map(e=>({bounds:rect(e),contained:e.scrollWidth<=e.clientWidth+2}));const enclosed=(a,b)=>a.left>=b.left-1&&a.right<=b.right+1&&a.top>=b.top-1&&a.bottom<=b.bottom+1;return {gap:parseFloat(getComputedStyle(el).gap),inside:enclosed(r,h),count:items.length,noOverflow:el.scrollWidth<=el.clientWidth+2&&document.documentElement.scrollWidth<=innerWidth+2,controls:items.every(i=>enclosed(i.bounds,r)&&i.bounds.height>=43&&i.contained),separated:items.every((i,n)=>items.slice(0,n).every(j=>Math.max(i.bounds.left-j.bounds.right,j.bounds.left-i.bounds.right,i.bounds.top-j.bounds.bottom,j.bounds.top-i.bounds.bottom)>=7))}}""")
                        if not geom['noOverflow']:
                            print('Document overflow diagnostics:',page.evaluate("""()=>Array.from(document.querySelectorAll('body *')).filter(e=>{const r=e.getBoundingClientRect();return r.width>0&&r.right>innerWidth+2&&getComputedStyle(e).position!=='fixed'}).slice(0,20).map(e=>({tag:e.tagName,classes:String(e.className),right:e.getBoundingClientRect().right,scrollWidth:e.scrollWidth,clientWidth:e.clientWidth}))"""))
                        assert geom['gap']>=8 and geom['inside'] and geom['count']==3 and geom['noOverflow'] and geom['controls'] and geom['separated'],geom
                        page.screenshot(path=OUT/f'{prefix}-viewport.png',animations='disabled')
                        row.screenshot(path=OUT/f'{prefix}-actions.png',animations='disabled')
                        button.click(); dialog=page.get_by_role('dialog',name=labels['title'],exact=True); expect(dialog).to_be_visible(); expect(dialog.get_by_text('Marina QA',exact=False)).to_be_visible()
                        bounds=dialog.bounding_box(); assert bounds and bounds['x']>=0 and bounds['y']>=0 and bounds['x']+bounds['width']<=width+1 and bounds['y']+bounds['height']<=height+1,bounds
                        page.keyboard.press('Escape'); expect(dialog).not_to_be_visible(); expect(button).to_be_focused()
                        assert not errors and not writes,(errors,writes)
                        results.append({'locale':locale,'theme':theme,'width':width,'geometry':geom,'dialogCancelFocus':True,'writes':0,'passed':True})
                    except Exception as error:
                        page.screenshot(path=OUT/f'{prefix}-failure.png'); results.append({'context':prefix,'error':str(error),'passed':False}); raise
                    finally:
                        page.unroute_all(behavior='wait'); ctx.unroute_all(behavior='wait'); ctx.close()
        browser.close()
finally:
    (OUT/'report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    for proc in processes: proc.terminate()
    for proc in processes:
        try: proc.wait(timeout=5)
        except subprocess.TimeoutExpired: proc.kill()
    for log in logs: log.close()
