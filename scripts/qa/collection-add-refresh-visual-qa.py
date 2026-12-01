"""Actual Chromium confirmed collection add refresh, using synthetic loopback only."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'qa-artifacts'/'collection-add-refresh';OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3290';API='http://127.0.0.1:3291'
HOME='/movies/collections/11111111-1111-4111-8111-111111111111'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3290','QA_API_PORT':'3291','QA_MOVIE_COUNT':'14','QA_COLLECTION_ADD_REFRESH':'true','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_PUBLIC_RANKING_TMDB_PICKER_ENABLED':'false','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{name}.log','w') for name in ('api','app')]
processes=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
results=[]
def block(route):
    u=urlparse(route.request.url)
    if f'{u.scheme}://{u.netloc}' in (ORIGIN,API,'ws://127.0.0.1:3290') or u.scheme in ('blob','about','data'):route.continue_()
    elif u.hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
    else:route.abort()
def hydrate(page):
    page.wait_for_function("""() => {const app=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(app)&&app.config.globalProperties?.$nuxt?.isHydrating!==true}""")
def picker(page,title):
    page.locator('.mm-home-add').click()
    form=page.locator('.mm-catalog-search');expect(form).to_be_visible()
    form.locator('input').fill(title);form.locator('button[type=submit]').click()
    result=page.locator('.mm-catalog-results').filter(has_text=title)
    expect(result).to_be_visible()
    return result
def leave_picker(page, dirty=False):
    if urlparse(page.url).path.endswith('/add'):
        page.go_back(wait_until='domcontentloaded')
    else:
        dialog=page.locator('dialog[open]').filter(has=page.locator('.mm-catalog-picker'))
        expect(dialog).to_be_visible()
        dialog.locator(':scope > .mm-modal-content > .mm-modal-header > button').click()
        # Dirty rejected search in the contextual dialog requires explicit discard.
        if dirty:
            confirmation=page.locator('dialog[open].mm-modal-strong')
            expect(confirmation).to_be_visible()
            confirmation.locator('.mm-button-primary').click()
        expect(dialog).not_to_be_visible()
    expect(page.locator('.mm-recent-strip')).to_be_visible()
def metrics(context):
    return context.request.get(API+'/qa/collection-add/metrics').json()
try:
    for _ in range(150):
        try:urllib.request.urlopen(ORIGIN,timeout=1).close();break
        except Exception:time.sleep(.2)
    else:raise RuntimeError('Synthetic app unavailable')
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        for locale in ('pt-BR','en'):
            labels=json.loads((ROOT/'i18n'/'locales'/locale/'ranking-catalog-picker.json').read_text())
            for theme in ('dark','light'):
                for width,height in ((390,844),(1440,900)):
                    pre=f'{locale}-{theme}-{width}'
                    context=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,service_workers='block',reduced_motion='reduce')
                    context.route('**/*',block);context.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}])
                    assert context.request.post(API+'/qa/collection-add/reset').status==204
                    assert context.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}).ok
                    page=context.new_page();page.set_default_timeout(15000);errors=[]
                    page.on('pageerror',lambda e:errors.append(str(e)))
                    try:
                        page.goto(ORIGIN+HOME,wait_until='domcontentloaded');hydrate(page)
                        recent=page.locator('.mm-recent-strip');grid=page.locator('.mm-poster-grid')
                        expect(recent).to_be_visible();expect(grid).to_be_visible()
                        expect(grid).to_have_attribute('aria-busy','false')
                        submit=page.locator('.mm-browse-toolbar-home .mm-search-submit');expect(submit).to_be_enabled()
                        search=page.locator('#collection-search');search.fill('Sol')
                        expect(page.locator('.mm-browse-toolbar-home .mm-search-clear')).to_be_visible()
                        search.press('Enter');expect(page.locator('.mm-filter-chips')).to_contain_text('Sol')
                        expect(grid).to_have_attribute('aria-busy','false')
                        expect(grid).not_to_contain_text('QA Reconciled Film')
                        expect(recent).not_to_contain_text('QA Reconciled Film')
                        result=picker(page,'QA Reconciled Film')
                        result.get_by_role('button',name=labels['addNamed'].replace('{title}','QA Reconciled Film')).click()
                        expect(page.get_by_text(labels['added'],exact=True).first).to_be_visible()
                        leave_picker(page)
                        expect(recent).to_contain_text('QA Reconciled Film',timeout=5000)
                        expect(search).to_have_value('Sol')
                        expect(page.locator('.mm-filter-chips')).to_contain_text('Sol')
                        expect(grid).to_have_attribute('aria-busy','false')
                        expect(grid).not_to_contain_text('QA Reconciled Film')
                        assert metrics(context)=={'writes':1,'staleReads':1,'confirmed':True}
                        page.screenshot(path=OUT/f'{pre}-filtered-confirmed.png',animations='disabled')
                        expect(submit).to_be_enabled();search.fill('');search.press('Enter')
                        expect(page.locator('.mm-filter-chips')).not_to_be_visible()
                        expect(grid).to_contain_text('QA Reconciled Film',timeout=5000)
                        page.screenshot(path=OUT/f'{pre}-all-confirmed.png',animations='disabled')
                        result=picker(page,'QA Rejected Film')
                        result.get_by_role('button',name=labels['addNamed'].replace('{title}','QA Rejected Film')).click()
                        expect(page.get_by_text(labels['attachError'],exact=True).first).to_be_visible()
                        leave_picker(page, dirty=True)
                        expect(recent).not_to_contain_text('QA Rejected Film');expect(grid).not_to_contain_text('QA Rejected Film')
                        assert metrics(context)=={'writes':2,'staleReads':1,'confirmed':True}
                        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
                        assert not errors,errors
                        results.append({'locale':locale,'theme':theme,'width':width,'confirmed':1,'rejected':1,'staleRead':1,'filterPreserved':True,'passed':True})
                    except Exception as e:
                        page.screenshot(path=OUT/f'{pre}-failure.png')
                        results.append({'locale':locale,'theme':theme,'width':width,'passed':False,'error':str(e)});raise
                    finally:context.close()
        browser.close()
finally:
    (OUT/'report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    for process in processes:process.terminate()
    for process in processes:
        try:process.wait(timeout=10)
        except subprocess.TimeoutExpired:process.kill()
    for log in logs:log.close()
