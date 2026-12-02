"""Real Chromium collection switcher typography, synthetic loopback only."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'qa-artifacts'/'collection-switcher-type';OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3300';API='http://127.0.0.1:3301'
HOME='/movies/collections/11111111-1111-4111-8111-111111111111'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3300','QA_API_PORT':'3301','QA_MOVIE_COUNT':'35','QA_LONG_TITLES':'true','QA_COLLECTION_ADD_DIALOG':'true','QA_COLLECTION_ADD_REFRESH':'true','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_PUBLIC_RANKING_TMDB_PICKER_ENABLED':'true','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{name}.log','w') for name in ('api','app')]
processes=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
results=[]
def block(route):
    u=urlparse(route.request.url)
    if f'{u.scheme}://{u.netloc}' in (ORIGIN,API) or u.scheme in ('blob','about','data'):route.continue_()
    elif u.hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
    else:route.abort()
def hydrate(page):page.wait_for_function("() => {const app=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(app)&&app.config.globalProperties?.$nuxt?.isHydrating!==true}")
def go(page,path):
    r=page.goto(ORIGIN+path,wait_until='domcontentloaded');assert r and r.ok;hydrate(page)
PREFERRED='22222222-2222-4222-8222-222222222222'
try:
    for _ in range(150):
        try:urllib.request.urlopen(ORIGIN,timeout=1).close();break
        except Exception:time.sleep(.2)
    else:raise RuntimeError('Synthetic app unavailable')
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        for theme in ('dark','light'):
            for width,height in ((320,720),(390,844),(1440,900)):
                label=f'{theme}-{width}'
                context=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,service_workers='block',reduced_motion='reduce',has_touch=width<761,is_mobile=width<761)
                context.route('**/*',block);context.add_cookies([{'name':'moviemux-language','value':'pt-BR','url':ORIGIN}])
                assert context.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}).ok
                page=context.new_page()
                page.route(ORIGIN+'/api/user/movie-collection-preference',lambda route:route.fulfill(json={'ranking_id':PREFERRED}))
                try:
                    go(page,HOME)
                    trigger=page.locator('.mm-switcher')
                    expect(trigger).to_be_visible();trigger.click()
                    dialog=page.locator('dialog.mm-switcher-dialog[open]')
                    expect(dialog).to_be_visible();expect(dialog.locator('.mm-switch-list a')).to_have_count(2)
                    expect(dialog.locator('.mm-switch-list small')).to_be_visible()
                    expect(dialog.locator('.mm-switch-list a[aria-current="page"]')).to_be_visible()
                    metrics=dialog.evaluate(r"""d=>{const h=d.querySelector('h2'),label=d.querySelector('label'),input=d.querySelector('input'),row=d.querySelector('.mm-switch-list a'),marker=d.querySelector('.mm-switch-list small'),close=d.querySelector('.mm-modal-header button'),all=d.querySelector('.mm-modal-content > a'),px=e=>parseFloat(getComputedStyle(e).fontSize),rect=e=>e.getBoundingClientRect(),r=rect(d);return {heading:px(h),label:px(label),input:px(input),row:px(row),marker:px(marker),touch:[input,row,close,all].map(e=>rect(e).height),left:r.left,right:r.right,top:r.top,bottom:r.bottom,w:innerWidth,h:innerHeight,glass:getComputedStyle(d).backdropFilter,insideHeading:Boolean(d.closest('h1'))}}""")
                    assert 22<=metrics['heading']<=26 and 13<=metrics['label']<=16 and 14<=metrics['input']<=16 and 14<=metrics['row']<=16 and 10<=metrics['marker']<=13,metrics
                    assert min(metrics['touch'])>=43.5 and metrics['left']>=0 and metrics['right']<=metrics['w'] and metrics['top']>=0 and metrics['bottom']<=metrics['h']+1 and 'blur(' in metrics['glass'] and not metrics['insideHeading'],metrics
                    page.screenshot(path=OUT/f'{label}-normal.png',animations='disabled')
                    dialog.locator('input').fill('Clube')
                    expect(dialog.locator('.mm-switch-list a')).to_have_count(1)
                    page.screenshot(path=OUT/f'{label}-filtered.png',animations='disabled')
                    page.keyboard.press('Escape');expect(dialog).not_to_be_visible();expect(trigger).to_be_focused()
                    trigger.click();expect(dialog).to_be_visible()
                    expect(dialog.locator('.mm-switch-list a')).to_have_count(2)
                    dialog.locator('.mm-switch-list a[href$="'+PREFERRED+'"]').click()
                    expect(page).to_have_url(ORIGIN+'/movies/collections/'+PREFERRED)
                    expect(dialog).not_to_be_visible()
                    results.append({'theme':theme,'width':width,'metrics':metrics,'passed':True})
                except Exception as error:
                    page.screenshot(path=OUT/f'{label}-failure.png');results.append({'label':label,'error':str(error),'passed':False});raise
                finally:context.close()
        browser.close()
finally:
    (OUT/'results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    for process in processes:process.terminate()
    for process in processes:
        try:process.wait(timeout=5)
        except subprocess.TimeoutExpired:process.kill()
    for log in logs:log.close()
