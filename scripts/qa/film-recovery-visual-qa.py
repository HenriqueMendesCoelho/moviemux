"""Recovery confirmation visual QA; browser responses are isolated synthetic fixtures."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'qa-artifacts'/'film-recovery';OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3300';API='http://127.0.0.1:3301'
HOME='/movies/collections/11111111-1111-4111-8111-111111111111'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3300','QA_API_PORT':'3301','QA_MOVIE_COUNT':'35','QA_COLLECTION_ADD_DIALOG':'true','QA_COLLECTION_ADD_REFRESH':'true','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_PUBLIC_RANKING_TMDB_PICKER_ENABLED':'true','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{name}.log','w') for name in ('api','app')]
processes=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
results=[]
def block(route):
    u=urlparse(route.request.url)
    if f'{u.scheme}://{u.netloc}' in (ORIGIN,API) or u.scheme in ('blob','about','data'):route.continue_()
    elif u.hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
    else:route.abort()
try:
    for _ in range(150):
        try:urllib.request.urlopen(ORIGIN,timeout=1).close();break
        except Exception:time.sleep(.2)
    else:raise RuntimeError('Synthetic app unavailable')
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        for locale in ('pt-BR','en'):
            for theme in ('dark','light'):
                for width,height in ((320,720),(390,844),(1440,900)):
                    prefix=f'{locale}-{theme}-{width}'
                    context=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,service_workers='block',reduced_motion='reduce',has_touch=width<761,is_mobile=width<761)
                    context.route('**/*',block)
                    context.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}])
                    assert context.request.post(API+'/qa/collection-add/reset').status==204
                    assert context.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}).ok
                    writes=[]
                    entry='22222222-2222-4222-8222-222222222222';token='33333333-3333-4333-8333-333333333333'
                    def recovery(route):
                        b=route.request.post_data_json
                        writes.append(b)
                        if b.get('recovery_token'):
                            assert b['recovery_token']==token
                            route.fulfill(status=200,json={'entry_id':entry})
                        else:
                            route.fulfill(status=409,json={'statusCode':409,'data':{'code':'ranking.entry_recovery_required','entry_id':entry,'movie_id':b['movie_id'],'removal_token':token}})
                    context.route(ORIGIN+'/api'+HOME+'/entries/catalog',recovery)
                    page=context.new_page();page.set_default_timeout(15000)
                    try:
                        page.goto(ORIGIN+HOME,wait_until='domcontentloaded')
                        page.wait_for_function("() => {const app=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(app)&&app.config.globalProperties?.$nuxt?.isHydrating!==true}")
                        page.locator('.mm-home-add').click()
                        picker=page.locator('dialog.mm-collection-add-dialog')
                        form=picker.locator('.mm-catalog-search')
                        form.locator('input').fill('QA Reconciled Film')
                        form.locator('button[type=submit]').click()
                        button=picker.locator('.mm-catalog-results button').first
                        expect(button).to_be_enabled();button.click()
                        actions=page.locator('dialog[open] .mm-recover-actions:visible')
                        expect(actions).to_be_visible()
                        assert len(writes)==1
                        rect=actions.evaluate("e=>{const r=e.getBoundingClientRect(),a=[...e.querySelectorAll('button')].map(b=>b.getBoundingClientRect());return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,view:innerWidth,height:innerHeight,buttons:a.map(x=>({top:x.top,width:x.width}))}}")
                        assert rect['left']>=0 and rect['right']<=width+1 and rect['bottom']<=height+1,rect
                        assert abs(rect['buttons'][0]['top']-rect['buttons'][1]['top'])<2,rect
                        page.screenshot(path=OUT/f'{prefix}-confirm.png',animations='disabled')
                        actions.locator('.mm-recover-cancel').click();expect(actions).not_to_be_visible();assert len(writes)==1
                        expect(button).to_be_enabled();button.click();expect(actions).to_be_visible()
                        with page.expect_response(lambda response: response.url==ORIGIN+'/api'+HOME+'/entries/catalog' and response.status==200):
                            actions.locator('.mm-recover-confirm').click()
                        expect(actions).not_to_be_visible()
                        assert len(writes)==3 and writes[-1]=={'movie_id':writes[-2]['movie_id'],'recovery_token':token},writes
                        results.append({'locale':locale,'theme':theme,'width':width,'passed':True})
                    finally:context.close()
        browser.close()
finally:
    (OUT/'report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    for process in reversed(processes):process.terminate()
    for process in processes:
        try:process.wait(timeout=10)
        except subprocess.TimeoutExpired:process.kill()
    for log in logs:log.close()
