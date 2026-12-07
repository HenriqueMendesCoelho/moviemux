"""Synthetic browser QA: Discord settings and bulk search, no webhook calls."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'qa-artifacts'/'discord-presentation';OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3310';API='http://127.0.0.1:3311'
HOME='/movies/collections/11111111-1111-4111-8111-111111111111'
ENV={**os.environ,'HOST':'127.0.0.1','PORT':'3310','QA_API_PORT':'3311','QA_MOVIE_COUNT':'35','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{name}.log','w') for name in ('api','app')]
processes=[subprocess.Popen(['node',file],cwd=ROOT,env=ENV,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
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
            for width,height in ((390,844),(1440,900)):
                prefix=f'{locale}-{theme}-{width}'
                context=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,service_workers='block',reduced_motion='reduce',has_touch=width<761,is_mobile=width<761)
                context.route('**/*',block)
                context.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}])
                assert context.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}).ok
                writes=[]
                presentation={'role_id':'123456789012345678','bot_name':'Cineminha'}
                def display(route):
                    if route.request.method=='PATCH':
                        body=route.request.post_data_json; writes.append(body); presentation.update(body)
                    else:assert route.request.method=='GET'
                    route.fulfill(status=200,json=presentation)
                def history(route):
                    assert route.request.method=='GET','No batch write permitted in visual QA'
                    route.fulfill(status=200,json={'revision':'33333333-3333-4333-8333-333333333333','dispatchEnabled':True,'nextAfter':None,'items':[{'roundId':'44444444-4444-4444-8444-444444444444','entryId':'55555555-5555-4555-8555-555555555555','title':'Sessão de teste','roundNumber':1,'status':'UNSENT'}]})
                context.route(ORIGIN+'/api'+HOME+'/integrations/discord/presentation',display)
                context.route(ORIGIN+'/api'+HOME+'/integrations/discord/backfill*',history)
                page=context.new_page();page.set_default_timeout(15000)
                try:
                    page.goto(ORIGIN+HOME+'/settings',wait_until='domcontentloaded')
                    page.wait_for_function("() => {const app=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(app)&&app.config.globalProperties?.$nuxt?.isHydrating!==true}")
                    page.locator('button[aria-controls=collection-settings-integrations]').click()
                    form=page.locator('.mm-presentation-form')
                    expect(form).to_be_visible()
                    name=form.locator('#collection-discord-name');role=form.locator('#collection-discord-role')
                    expect(name).to_have_value('Cineminha');expect(role).to_have_value('123456789012345678')
                    name.fill('Cineminha APP')
                    with page.expect_response(lambda response: response.url==ORIGIN+'/api'+HOME+'/integrations/discord/presentation' and response.request.method=='PATCH' and response.status==200):
                        form.locator('button[type=submit]').click()
                    expect(form.locator('button[type=submit]')).to_be_disabled()
                    assert writes==[{'role_id':'123456789012345678','bot_name':'Cineminha APP'}],writes
                    form.scroll_into_view_if_needed()
                    page.screenshot(path=OUT/f'{prefix}-settings.png',animations='disabled',full_page=True)
                    page.locator('.mm-discord-history-trigger').click()
                    box=page.locator('dialog[open] .mm-history-search')
                    expect(box).to_be_visible()
                    rect=box.evaluate("e=>{const a=e.querySelector('svg').getBoundingClientRect(),b=e.querySelector('input').getBoundingClientRect(),r=e.getBoundingClientRect();return {iconRight:a.right,inputLeft:b.left,containerLeft:r.left,containerRight:r.right,inputWidth:b.width,view:innerWidth}}")
                    assert rect['iconRight']<=rect['inputLeft'] and rect['inputWidth']>30 and rect['containerLeft']>=0 and rect['containerRight']<=rect['view']+1,rect
                    page.screenshot(path=OUT/f'{prefix}-history.png',animations='disabled')
                    box.locator('input').fill('Sessão')
                    expect(box.locator('input')).to_have_value('Sessão')
                    results.append({'locale':locale,'theme':theme,'width':width,'passed':True,'search':rect})
                finally:context.close()
        browser.close()
finally:
    (OUT/'report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    for process in reversed(processes):process.terminate()
    for process in processes:
        try:process.wait(timeout=10)
        except subprocess.TimeoutExpired:process.kill()
    for log in logs:log.close()
