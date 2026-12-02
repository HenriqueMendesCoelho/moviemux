"""Real Chromium collection card recovery action, synthetic loopback only."""
import json, os, re, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'qa-artifacts'/'collection-card-removal';OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3300';API='http://127.0.0.1:3301'
HOME='/movies/collections/11111111-1111-4111-8111-111111111111'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3300','QA_API_PORT':'3301','QA_MOVIE_COUNT':'35','QA_LONG_TITLES':'true','QA_PROGRESSION_LEVEL':'1','QA_COLLECTION_ADD_DIALOG':'true','QA_COLLECTION_ADD_REFRESH':'true','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_PUBLIC_RANKING_TMDB_PICKER_ENABLED':'true','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{name}.log','w') for name in ('api','app')]
processes=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
results=[]
def external(url):
    u=urlparse(url)
    return f'{u.scheme}://{u.netloc}' not in (ORIGIN,API) and u.scheme not in ('blob','about','data')
def block(route):
    u=urlparse(route.request.url)
    if u.hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
    else:route.abort()
def hydrate(page):page.wait_for_function("() => {const app=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(app)&&app.config.globalProperties?.$nuxt?.isHydrating!==true}")
def go(page,path):
    r=page.goto(ORIGIN+path,wait_until='domcontentloaded');assert r and r.ok;hydrate(page)
def assert_removal_style(panel,theme,width,label,phase):
    remove=panel.locator('button.mm-context-danger');expect(remove).to_be_visible()
    g=panel.evaluate("""el=>{const item=el.querySelector('button.mm-context-danger'),icons=Array.from(el.querySelectorAll('.mm-context-items button svg,.mm-context-items a svg')),r=item.getBoundingClientRect(),icon=item.querySelector('svg'),ir=icon?.getBoundingClientRect();return {color:getComputedStyle(item).color,iconColor:icon&&getComputedStyle(icon).stroke,iconWidth:ir?.width,iconHeight:ir?.height,aligned:!!ir&&icons.length===3&&icons.every(x=>Math.abs(x.getBoundingClientRect().left-ir.left)<1),centered:!!ir&&Math.abs((r.top+r.bottom)/2-(ir.top+ir.bottom)/2)<1,touch:r.height,glass:getComputedStyle(el).backdropFilter}}""")
    expected='rgb(138, 53, 69)' if theme=='light' else 'rgb(231, 166, 176)'
    assert g['color']==expected and g['iconColor']==expected and g['iconWidth']==20 and g['iconHeight']==20 and g['aligned'] and g['centered'] and g['touch']>=43 and 'blur' in g['glass'],g
    def assert_red_background(stage):
        v=remove.evaluate("""e=>({color:getComputedStyle(e).backgroundColor,hover:e.matches(':hover'),focused:document.activeElement===e})""")
        channels=re.findall(r'[0-9.]+',v['color'])
        assert len(channels)==4 and tuple(int(n) for n in channels[:3])==(204,69,91) and abs(float(channels[3])-0.12)<=0.005,{'stage':stage,'actual':v}
        return v
    if width>=761:
        remove.hover()
        expect(remove).to_be_focused()
        g['hover']=assert_red_background('hover');assert g['hover']['hover'],g
    panel.screenshot(path=OUT/f'{label}-{phase}-menu-detail.png',animations='disabled')
    if width>=761:
        panel.locator('[role=menuitem]').first.hover()
        panel.locator('[role=menuitem]').first.press('End')
        expect(remove).to_be_focused()
        g['focus']=assert_red_background('keyboard focus');assert g['focus']['focused'] and not g['focus']['hover'],g
    return g

def menu(page, selector):
    trigger=page.locator(selector).first.locator('.mm-context-trigger')
    expect(trigger).to_be_visible();trigger.click()
    panel=page.locator('.mm-context-options:visible')
    expect(panel).to_be_visible()
    return trigger,panel
CAPABILITY={'owner':['READ','REMOVE_ENTRY'],'own':['READ','REMOVE_OWN_ENTRY'],'read':['READ'],'archived':['READ','REMOVE_ENTRY']}
LOCAL=ORIGIN+'/api/movies/collections/11111111-1111-4111-8111-111111111111'
try:
    for _ in range(150):
        try:urllib.request.urlopen(ORIGIN,timeout=1).close();break
        except Exception:time.sleep(.2)
    else:raise RuntimeError('Synthetic app unavailable')
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get('QA_CHROMIUM_EXECUTABLE') or None)
        for theme in ('dark','light'):
            for width,height in ((320,720),(390,844),(430,932),(1440,900)):
                for mode,allowed in CAPABILITY.items():
                    label=f'{theme}-{width}-{mode}'
                    context=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,service_workers='block',reduced_motion='reduce',has_touch=width<761,is_mobile=width<761)
                    context.route(external,block)
                    context.add_cookies([{'name':'moviemux-language','value':'pt-BR','url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}])
                    assert context.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}).ok
                    page=context.new_page()
                    previews=[];writes=[];removed=set();errors=[];styles=[]
                    page.on('pageerror',lambda error:errors.append(str(error)))
                    def summary(route):
                        upstream=route.fetch();data=upstream.json()
                        data['capabilities']=allowed
                        if mode=='archived':data['archived']=True
                        route.fulfill(response=upstream,json=data)
                    def browse(route):
                        upstream=route.fetch();data=upstream.json()
                        if isinstance(data.get('items'),list):
                            data['items']=[item for item in data['items'] if item.get('entry_id') not in removed]
                            if isinstance(data.get('total'),int):data['total']=max(data['total']-len(removed),0)
                        route.fulfill(response=upstream,json=data)
                    def removal(route):
                        path=urlparse(route.request.url).path
                        entry=path.split('/entries/')[1].split('/')[0]
                        assert route.request.method in ('GET','DELETE')
                        if route.request.method=='GET':
                            previews.append(entry)
                            if mode=='own':
                                route.fulfill(status=403,json={'data':{'code':'ranking.entry_not_available'}});return
                            route.fulfill(status=200,json={'entry_id':entry,'version':1,'removed_at':None,'expires_at':None,'warning_code':'ranking.entry_removal_permanent_after_retention','recovery_seconds':86400})
                        else:
                            assert mode=='owner' and entry in previews
                            assert json.loads(route.request.post_data)=={'expected_version':1,'confirm':True}
                            writes.append(entry);removed.add(entry)
                            route.fulfill(status=200,json={'entry_id':entry,'version':2,'removed_at':'2026-12-02T00:00:00Z','expires_at':'2026-12-03T00:00:00Z','warning_code':'ranking.entry_removal_permanent_after_retention','recovery_seconds':86400})
                    page.route(LOCAL,summary)
                    page.route(LOCAL+'/library?*',browse)
                    page.route(LOCAL+'/entries/*/removal-preview',removal)
                    page.route(LOCAL+'/entries/*',removal)
                    try:
                        go(page,HOME)
                        expect(page.locator('html')).to_have_attribute('data-theme',theme)
                        expect(page.locator('.mm-poster-grid .mm-poster-card').first).to_be_visible()
                        trigger,panel=menu(page,'.mm-poster-grid .mm-poster-card')
                        remove=panel.get_by_text('Remover filme',exact=True)
                        if mode in ('read','archived'):
                            expect(remove).to_have_count(0);assert not previews and not writes
                        else:
                            expect(remove).to_be_visible()
                            styles.append(assert_removal_style(panel,theme,width,label,'grid'))
                            page.screenshot(path=OUT/f'{label}-grid-menu.png',animations='disabled')
                            remove.click()
                            if mode=='own':
                                expect(page.get_by_text('Esta ação não está disponível nesta coleção.',exact=True)).to_be_visible()
                                assert len(previews)==1 and not writes
                            else:
                                dialog=page.locator('dialog.mm-modal-strong[open]')
                                expect(dialog).to_be_visible()
                                expect(dialog).to_contain_text('Remover filme da coleção?')
                                page.screenshot(path=OUT/f'{label}-confirm.png',animations='disabled')
                                dialog.locator('footer button').first.click()
                                expect(dialog).not_to_be_visible();assert not writes
                                expect(trigger).to_be_focused()
                                trigger,panel=menu(page,'.mm-poster-grid .mm-poster-card')
                                href=page.locator('.mm-poster-grid .mm-poster-card').first.locator('a').first.get_attribute('href')
                                entry=href.rsplit('/',1)[-1]
                                panel.get_by_text('Remover filme',exact=True).click();expect(dialog).to_be_visible()
                                dialog.get_by_role('button',name='Remover filme',exact=True).click()
                                expect(page.locator('.mm-poster-grid a[href="'+href+'"]')).to_have_count(0)
                                assert writes==[entry],writes
                                expect(page.get_by_text('Filme removido.',exact=False)).to_be_visible()
                                trigger,panel=menu(page,'.mm-recent-strip .mm-poster-card')
                                expect(panel.get_by_text('Remover filme',exact=True)).to_be_visible()
                                styles.append(assert_removal_style(panel,theme,width,label,'recent'))
                                page.screenshot(path=OUT/f'{label}-recent-menu.png',animations='disabled')
                                recent_href=page.locator('.mm-recent-strip .mm-poster-card').first.locator('a').first.get_attribute('href')
                                recent_entry=recent_href.rsplit('/',1)[-1]
                                panel.get_by_text('Remover filme',exact=True).click();expect(dialog).to_be_visible()
                                dialog.get_by_role('button',name='Remover filme',exact=True).click()
                                expect(page.locator('.mm-poster-card a[href="'+recent_href+'"]')).to_have_count(0)
                                assert writes==[entry,recent_entry],writes
                        assert not errors,errors
                        results.append({'theme':theme,'width':width,'mode':mode,'previews':len(previews),'writes':len(writes),'semanticIcon':mode in ('owner','own'),'styles':styles,'passed':True})
                    except Exception as error:
                        page.screenshot(path=OUT/f'{label}-failure.png');results.append({'label':label,'error':str(error),'passed':False});raise
                    finally:
                        # Drain page-level fixture handlers before destroying their API responses.
                        page.unroute_all(behavior='wait')
                        page.goto('about:blank',wait_until='load')
                        context.unroute_all(behavior='wait')
                        context.close()
        browser.close()
finally:
    (OUT/'results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    for process in processes:process.terminate()
    for process in processes:
        try:process.wait(timeout=5)
        except subprocess.TimeoutExpired:process.kill()
    for log in logs:log.close()
