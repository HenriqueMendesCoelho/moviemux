"""Visual QA for initial private TV slice using local deterministic fixture only."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'qa-artifacts'/'tv'
OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3140'
API='http://127.0.0.1:3141'
C='11111111-1111-4111-8111-111111111111'
E='22222222-2222-4222-8222-222222222222'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3140','QA_API_PORT':'3141','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TV_ENABLED':'true','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/'fixture.log','w'),open(OUT/'app.log','w')]
processes=[subprocess.Popen(['node','scripts/qa/tv-mock-api.mjs'],cwd=ROOT,env=env,stdout=logs[0],stderr=subprocess.STDOUT),subprocess.Popen(['node','.output/server/index.mjs'],cwd=ROOT,env=env,stdout=logs[1],stderr=subprocess.STDOUT)]
results=[]
def block(route):
    u=urlparse(route.request.url)
    if u.scheme in ('blob','about','data') or (u.scheme=='http' and u.hostname=='127.0.0.1' and u.port in (3140,3141)):
        route.continue_()
    elif u.hostname=='fonts.googleapis.com':
        route.fulfill(status=200,content_type='text/css',body='')
    else: route.abort()
def shot(page,locale,theme,width,name):
    expect(page.locator('html')).to_have_attribute('data-theme',theme)
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'overflow {locale} {theme} {width} {name}'
    page.screenshot(path=OUT/f'{locale}-{theme}-{width}-{name}.png',full_page=True,animations='disabled')
    results.append({'locale':locale,'theme':theme,'width':width,'page':name,'passed':True})
try:
    for _ in range(150):
        try:
            urllib.request.urlopen(ORIGIN,timeout=1).close()
            break
        except Exception:time.sleep(.2)
    else: raise RuntimeError('Fixture app did not start')
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        for locale in ('pt-BR','en'):
            l=json.loads((ROOT/'i18n'/'locales'/locale/'tv.json').read_text())
            for theme in ('dark','light'):
                for width,height in ((390,844),(1440,900)):
                    ctx=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,service_workers='block')
                    ctx.route('**/*',block)
                    ctx.add_cookies([{'name':'theme','value':theme,'url':ORIGIN},{'name':'moviemux-language','value':locale,'url':ORIGIN}])
                    response=ctx.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN,'Content-Type':'application/json'},data={'email':'qa@test.local','password':'synthetic'})
                    assert response.ok, response.status
                    page=ctx.new_page()
                    page.goto(ORIGIN+'/tv/collections')
                    expect(page.get_by_role('link',name='Séries da madrugada',exact=False)).to_be_visible()
                    shot(page,locale,theme,width,'directory')
                    page.get_by_role('link',name='Séries da madrugada',exact=False).click()
                    expect(page.get_by_role('link',name='Entre constelações')).to_be_visible()
                    shot(page,locale,theme,width,'collection')
                    page.wait_for_function("() => Boolean(document.querySelector('#__nuxt')?.__vue_app__)")
                    page.locator('.mm-recommend-media').click()
                    form=page.locator('dialog[open] .mm-recommend-form');expect(form).to_be_visible()
                    expect(form.get_by_text('Colega de QA')).to_be_visible()
                    form.locator('input[type=radio]').check()
                    form.locator('textarea').fill('Synthetic TV recommendation')
                    shot(page,locale,theme,width,'recommend-series')
                    with page.expect_response(lambda r:r.url.endswith('/api/recommendations') and r.request.method=='POST') as sent:
                        form.locator('button[type=submit]').click()
                    assert sent.value.status==201, sent.value.status
                    expect(form).not_to_be_visible()

                    page.get_by_role('button',name=l['settings'],exact=True).click()
                    expect(page.get_by_role('heading',name=l['members'],exact=True)).to_be_visible()
                    expect(page.locator('strong').filter(has_text='QA TV').locator('.mm-identity-badge-art')).to_have_count(2)
                    shot(page,locale,theme,width,'settings')
                    page.get_by_role('button',name=l['settings'],exact=True).click()
                    page.get_by_role('link',name='Entre constelações').click()
                    expect(page.get_by_role('button',name=l['season']+' 1')).to_be_visible()
                    page.get_by_role('button',name=l['season']+' 1').click()
                    page.get_by_role('button',name=l['episode']+' 1',exact=False).click()
                    expect(page.get_by_text(l['hidden'],exact=True)).to_be_visible()
                    expect(page.get_by_text('Colega de QA',exact=True)).to_have_count(0)
                    expect(page.locator('.mm-self-identity-name').filter(has_text='QA TV')).to_be_visible()
                    expect(page.locator('.mm-self-identity').filter(has_text='QA TV').locator('.mm-identity-badge-art')).to_have_count(2)
                    shot(page,locale,theme,width,'hidden-episode')
                    page.get_by_role('button',name='0',exact=True).click()
                    page.get_by_role('button',name=l['save'],exact=True).click()
                    expect(page.get_by_role('button',name='0',exact=True)).to_have_attribute('aria-pressed','true')
                    expect(page.get_by_role('button',name=l['episode']+' 1',exact=False)).to_contain_text(l['ownScore']+': 0')
                    page.get_by_role('button',name=l['reveal'],exact=True).click()
                    confirm=json.loads((ROOT/'i18n'/'locales'/locale/'components.json').read_text())['confirm']
                    page.get_by_role('button',name=confirm,exact=True).click()
                    peer_row=page.locator('.mm-tv-review-identity').filter(has_text='Colega de QA')
                    expect(peer_row).to_be_visible()
                    expect(peer_row.locator('.mm-identity-badge-art')).to_have_count(1)
                    shot(page,locale,theme,width,'revealed-episode')
                    ctx.close()
        browser.close()
finally:
    (OUT/'report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    for process in processes:process.terminate()
    for process in processes:process.wait(timeout=10)
    for log in logs:log.close()
