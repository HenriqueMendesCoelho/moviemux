"""Real Chromium compact history, cursor pages and notification deep link; synthetic local data only."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2]; OUT=ROOT/'qa-artifacts'/'recommendation-compact-history'; OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3314'; API='http://127.0.0.1:3315'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3314','QA_API_PORT':'3315','QA_MOVIE_COUNT':'14','QA_RECOMMENDATIONS':'true','QA_PROGRESSION_LEVEL':'1','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{name}.log','w') for name in ('api','app')]
processes=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
results=[]
def item(i,direction):
    return {'recommendation_id':f'73000000-0000-4000-8000-{i:012d}','direction':direction,'counterpart':{'display_name':'Amiga de Cinema QA','avatar_url':None,'progression_badge':None},'media_type':'MOVIE','tmdb_id':100,'title':f'História de cinema {i}','poster_path':'/film0.png','message':'Uma história divertida para assistir no fim de semana. Mensagem maior para verificar a prévia de duas linhas e expansão completa.','created_at':'2026-11-30T10:00:00Z','unread':direction=='INCOMING' and i%3==0,'response':None,'responded_at':None}
rows={'INCOMING':[item(i,'INCOMING') for i in range(1,43)],'OUTGOING':[item(101,'OUTGOING')]}
def external(url):
    u=urlparse(url); return f'{u.scheme}://{u.netloc}' not in (ORIGIN,API,'ws://127.0.0.1:3314') and u.scheme not in ('blob','about','data')
def block(route):
    if urlparse(route.request.url).hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
    else:route.abort()
def hydrate(page):page.wait_for_function("() => {const a=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(a)&&a.config.globalProperties?.$nuxt?.isHydrating!==true}")
try:
    for _ in range(150):
        try:urllib.request.urlopen(ORIGIN,timeout=1).close();break
        except Exception:time.sleep(.2)
    else:raise RuntimeError('Synthetic app unavailable')
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get('QA_CHROMIUM_EXECUTABLE') or None)
        for locale in ('pt-BR','en'):
            for theme in ('dark','light'):
                for width,height in ((320,720),(390,844),(430,932),(1440,900)):
                    prefix=f'{locale}-{theme}-{width}';ctx=browser.new_context(viewport={'width':width,'height':height},has_touch=width<600,color_scheme=theme,service_workers='block',reduced_motion='reduce');ctx.route(external,block)
                    ctx.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}]);assert ctx.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}).ok
                    page=ctx.new_page();page.set_default_timeout(15000);errors=[];writes=[];requests=[]
                    page.on('pageerror',lambda e:errors.append(str(e)))
                    page.on('request',lambda r:writes.append(r.url) if r.method!='GET' and '/api/recommendations' in r.url else None)
                    def paged(route):
                        q=parse_qs(urlparse(route.request.url).query);direction=q['direction'][0];limit=int(q['limit'][0]);after=q.get('after',[None])[0];values=rows[direction]
                        start=next((idx+1 for idx,row in enumerate(values) if row['recommendation_id']==after),0)
                        page_rows=values[start:start+limit];cursor=page_rows[-1]['recommendation_id'] if start+limit<len(values) else None
                        requests.append((direction,after));route.fulfill(status=200,json={'items':page_rows,'next_cursor':cursor})
                    page.route(ORIGIN+'/api/recommendations?*',paged)
                    try:
                        page.goto(ORIGIN+'/recommendations',wait_until='domcontentloaded');hydrate(page)
                        cards=page.locator('.mm-recommendation-card');expect(cards).to_have_count(20);expect(page.locator('.mm-recommendation-toggle[aria-expanded=false]')).to_have_count(20)
                        first=cards.first;toggle=first.locator('.mm-recommendation-toggle');expect(first.locator('.mm-recommendation-media-actions')).to_have_count(0)
                        g=first.evaluate("""el=>{const r=el.getBoundingClientRect(),p=el.querySelector('.mm-recommendation-poster').getBoundingClientRect(),b=el.querySelector('.mm-recommendation-toggle').getBoundingClientRect();return {height:r.height,poster:p.width,target:b.width>=44&&b.height>=44,overflow:el.scrollWidth>el.clientWidth+2||document.documentElement.scrollWidth>innerWidth+2}}""")
                        assert g['height']<=200 and g['poster']<=56.5 and g['target'] and not g['overflow'],g
                        page.screenshot(path=OUT/f'{prefix}-collapsed.png',animations='disabled');first.screenshot(path=OUT/f'{prefix}-compact-card.png',animations='disabled')
                        toggle.click();expect(first.locator('.mm-recommendation-media-actions')).to_be_visible();expect(first.locator('.mm-recommendation-message')).to_be_visible();assert first.bounding_box()['height']>g['height']
                        first.screenshot(path=OUT/f'{prefix}-expanded-card.png',animations='disabled');toggle.click();expect(first.locator('.mm-recommendation-media-actions')).to_have_count(0)
                        page.locator('.mm-recommendation-more').scroll_into_view_if_needed();expect(cards).to_have_count(40)
                        page.locator('.mm-recommendation-more').scroll_into_view_if_needed();expect(cards).to_have_count(42);expect(page.locator('.mm-recommendation-more')).to_have_count(0)
                        assert requests[:3]==[('INCOMING',None),('INCOMING',rows['INCOMING'][19]['recommendation_id']),('INCOMING',rows['INCOMING'][39]['recommendation_id'])],requests
                        position=page.evaluate('window.scrollY');assert position>0
                        # Exercise tab switching without Playwright scrolling the tab button into view.
                        page.locator('.mm-recommendation-tab').nth(1).evaluate('e=>e.click()');expect(cards).to_have_count(1)
                        page.locator('.mm-recommendation-tab').nth(0).evaluate('e=>e.click()');expect(cards).to_have_count(42)
                        page.wait_for_function('(y)=>Math.abs(window.scrollY-y)<=2',arg=position)
                        assert len(requests)==4,requests
                        target=rows['INCOMING'][24]['recommendation_id'];page.goto(ORIGIN+'/recommendations?direction=INCOMING&recommendation='+target,wait_until='domcontentloaded');hydrate(page)
                        selected=page.locator('#recommendation-toggle-'+target);expect(selected).to_have_attribute('aria-expanded','true');expect(selected).to_be_focused();expect(page.locator('.mm-recommendation-toggle[aria-expanded=true]')).to_have_count(1)
                        assert not errors and not writes,(errors,writes)
                        results.append({'locale':locale,'theme':theme,'width':width,'geometry':g,'cursorPages':3,'tabCache':True,'scrollRestored':True,'deepLink':True,'writes':0,'passed':True})
                    except Exception as error:
                        page.screenshot(path=OUT/f'{prefix}-failure.png');results.append({'context':prefix,'error':str(error),'passed':False});raise
                    finally:page.unroute_all(behavior='wait');ctx.unroute_all(behavior='wait');ctx.close()
        browser.close()
finally:
    (OUT/'report.json').write_text(json.dumps(results,indent=2))
    for p in processes:p.terminate()
    for p in processes:
        try:p.wait(timeout=5)
        except subprocess.TimeoutExpired:p.kill()
    for log in logs:log.close()
