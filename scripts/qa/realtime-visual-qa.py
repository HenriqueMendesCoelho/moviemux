"""Actual Chromium, synthetic loopback REST/Socket.IO transports exclusively."""
import json,os,secrets,subprocess,time,urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'qa-artifacts'/'realtime';OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3100';API='http://127.0.0.1:3101';SOCKET='http://127.0.0.1:3102'
RANK='11111111-1111-4111-8111-111111111111';OTHER='22222222-2222-4222-8222-222222222222';ENTRY='00000000-0000-4000-8000-000000000100'
HOME=f'/movies/collections/{RANK}';DETAIL=HOME+'/films/'+ENTRY
env={**os.environ,'HOST':'127.0.0.1','PORT':'3100','QA_API_PORT':'3101','QA_REALTIME_ONLY':'true','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':SOCKET,'NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{x}.log','w') for x in ('api','socket','app')]
processes=[subprocess.Popen(['node',f],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for f,log in zip(('scripts/qa/collections-mock-api.ts','scripts/qa/realtime-socket-fixture.mjs','.output/server/index.mjs'),logs)]
results=[];errors=[];blocked=set()
def request(url,body=None):
    args={'data':json.dumps(body).encode(),'headers':{'Content-Type':'application/json'}} if body is not None else {}
    with urllib.request.urlopen(urllib.request.Request(url,**args),timeout=3) as r:return json.loads(r.read()) if r.status==200 else None
def wait(test,label,timeout=15,page=None):
    end=time.monotonic()+timeout
    while time.monotonic()<end:
        try:
            if test():return
        except Exception:pass
        page.wait_for_timeout(100) if page else time.sleep(.1)
    raise AssertionError(f'Timed out at {label}')
def block(route):
    parsed=urlparse(route.request.url)
    if f'{parsed.scheme}://{parsed.netloc}' in (ORIGIN,API,SOCKET,'ws://127.0.0.1:3100') or parsed.scheme in ('data','blob'):
        route.continue_()
    else:blocked.add(f'{parsed.scheme}://{parsed.netloc}');route.abort()
def count():return request(SOCKET+'/qa/state').get(RANK,0)
def active():return request(SOCKET+'/qa/active').get(RANK,0)
def wait_subscription(page,before,label):wait(lambda:count()>before and active()==1,label,20,page)
def update(score):request(API+'/qa/realtime-score',{'score':score})
def invalidate(rank=RANK):request(SOCKET+'/qa/invalidate',{'collection_id':rank})
def reads(suffix):
    return sum(count for path,count in request(API+'/qa/realtime-metrics').items() if path.endswith(suffix))
def capture(page,locale,theme,width,name):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+2')
    page.screenshot(path=str(OUT/f'{locale}-{theme}-{width}-{name}.png'),animations='disabled')
try:
    wait(lambda: urllib.request.urlopen(ORIGIN,timeout=1).status==200,'app-startup')
    with sync_playwright() as p:
        browser=p.chromium.launch()
        for locale,theme,width in [('pt-BR','dark',390),('pt-BR','light',1440),('en','light',390),('en','dark',1440)]:
            context=browser.new_context(viewport={'width':width,'height':844 if width==390 else 900},color_scheme=theme,reduced_motion='reduce',service_workers='block')
            context.route('**/*',block)
            context.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}])
            page=context.new_page();page.set_default_timeout(10000)
            page.on('pageerror',lambda e:errors.append(str(e)))
            observations=[]
            def observe(response):
                path=urlparse(response.url).path
                if path.startswith('/api/movies/collections/') and response.request.method=='GET':
                    observations.append({'path':path,'status':response.status})
            page.on('response',observe)
            stage='film-initial'
            try:
                update(8)
                login=context.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN,'Content-Type':'application/json'},data={'email':'demo@moviemux.test','password':'fictional-test-only'});assert login.ok
                before=count();page.goto(ORIGIN+DETAIL,wait_until='domcontentloaded')
                mean=page.locator('.mm-film-average strong').first
                expect(mean).to_be_visible();wait_subscription(page,before,'film-subscription')
                page.wait_for_timeout(1300)
                mean.scroll_into_view_if_needed()
                old=mean.inner_text();detail_reads=reads('/library/'+ENTRY)
                capture(page,locale,theme,width,'film-before-invalidation')
                stage='film-unrelated-invalidation'
                update(10);invalidate(OTHER);page.wait_for_timeout(700)
                assert mean.inner_text()==old and reads('/library/'+ENTRY)==detail_reads
                stage='film-visible-invalidation'
                invalidate();invalidate()
                expected='9,7' if locale=='pt-BR' else '9.7'
                expect(mean).to_contain_text(expected,timeout=6000)
                assert reads('/library/'+ENTRY)==detail_reads+1
                mean.scroll_into_view_if_needed()
                capture(page,locale,theme,width,'film-realtime')
                stage='film-reconnect'
                # Deliberately reconnect inside the existing 2s focus coalesce window.
                page.wait_for_timeout(300);before=count()
                update(7);request(SOCKET+'/qa/reconnect',{'collection_id':RANK})
                wait_subscription(page,before,'film-reconnect-subscription')
                expect(mean).to_contain_text('8,7' if locale=='pt-BR' else '8.7',timeout=10000)
                stage='home-initial'
                before=count();page.goto(ORIGIN+HOME,wait_until='domcontentloaded')
                card=page.locator('.mm-poster-grid .mm-poster-card').filter(has_text='Além do horizonte').first
                expect(card.locator('.mm-rating')).to_be_visible();wait_subscription(page,before,'home-subscription')
                stage='home-visible-invalidation'
                page.wait_for_timeout(1300);update(10);invalidate()
                expect(card.locator('.mm-rating')).to_contain_text(expected,timeout=6000)
                card.scroll_into_view_if_needed()
                capture(page,locale,theme,width,'home-realtime')
                stage='statistics-initial'
                before=count();page.goto(ORIGIN+HOME+'/statistics',wait_until='domcontentloaded')
                expect(page.locator('.mm-stats-grid')).to_be_visible();wait_subscription(page,before,'statistics-subscription')
                stage='statistics-visible-invalidation'
                page.wait_for_timeout(1600)
                with page.expect_response(lambda r: urlparse(r.url).path == '/api'+HOME+'/statistics' and r.request.method=='GET',timeout=10000) as refreshed:
                    update(6);invalidate()
                assert refreshed.value.ok
                page.wait_for_timeout(300)
                expect(page.locator('.mm-stats-grid')).to_be_visible()
                capture(page,locale,theme,width,'statistics-realtime')
                results.append({'locale':locale,'theme':theme,'width':width,'passed':True,'observations':observations[-30:]})
            except Exception as e:
                results.append({'locale':locale,'theme':theme,'width':width,'stage':stage,'error':str(e)[:1000],'observations':observations[-30:],'subscriptions':count(),'active':active()})
                page.screenshot(path=str(OUT/f'{locale}-{theme}-{width}-failure.png'))
            finally:context.close()
        browser.close()
finally:
    for process in processes:process.terminate()
    for process in processes:
        try:process.wait(timeout=5)
        except subprocess.TimeoutExpired:process.kill()
    for log in logs:log.close()
    (OUT/'report.json').write_text(json.dumps({'results':results,'errors':errors,'blocked_origins':sorted(blocked)},indent=2))
assert not errors and all(x.get('passed') for x in results),'Realtime browser QA failed; see report'
