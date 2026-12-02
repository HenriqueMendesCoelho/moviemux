"""Exact real browser administration manual Legacy medal dialog; synthetic loopback only."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'qa-artifacts'/'admin-medal-manager';OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3280';API='http://127.0.0.1:3281';TARGET='614c1002-3cac-4be4-8bb6-6ff252cfe346'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3280','QA_API_PORT':'3281','QA_PROGRESSION_LEVEL':'1','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{x}.log','w') for x in ('api','app')];procs=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
results=[]
def ready():
    for _ in range(150):
        try:urllib.request.urlopen(ORIGIN,timeout=1).close();return
        except Exception:time.sleep(.2)
    raise RuntimeError('Synthetic app not ready')
def block(route):
    u=urlparse(route.request.url)
    if f'{u.scheme}://{u.netloc}' in (ORIGIN,API,'ws://127.0.0.1:3280') or u.scheme in ('data','about','blob'):route.continue_()
    elif u.hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
    else:route.abort()
def shot(page,name):
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+2');page.screenshot(path=OUT/f'{name}.png',animations='disabled')
try:
    ready()
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        for locale in ('pt-BR','en'):
            messages=json.loads((ROOT/'i18n'/'locales'/locale/'progression.json').read_text());account=json.loads((ROOT/'i18n'/'locales'/locale/'account.json').read_text())
            for theme in ('dark','light'):
                for width,height in ((320,720),(390,844),(1440,900)):
                    ctx=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,has_touch=width<600,service_workers='block',reduced_motion='reduce');ctx.route('**/*',block);ctx.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}]);assert ctx.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}).ok
                    page=ctx.new_page();page.set_default_timeout(15000);errors=[];reads=[];writes=[];page.on('pageerror',lambda error:errors.append(str(error)))
                    def observe(res):
                        if '/legacy-badge' in res.url:
                            if res.request.method=='PUT':writes.append({'path':urlparse(res.url).path,'status':res.status,'body':res.request.post_data_json})
                            if res.request.method=='GET':reads.append({'path':urlparse(res.url).path,'status':res.status})
                    page.on('response',observe);prefix=f'{locale}-{theme}-{width}'
                    try:
                        page.goto(ORIGIN+'/adm',wait_until='domcontentloaded');page.wait_for_function("""() => {const a=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(a)&&a.config.globalProperties?.$nuxt?.isHydrating!==true}""")
                        expect(page.locator('html')).to_have_attribute('data-theme',theme)
                        tab=page.get_by_role('button',name=account['allUsers'],exact=True);tab.click();expect(tab).to_have_attribute('aria-pressed','true')
                        row=page.locator('table.mm-data-table tbody tr').filter(has_text='Outro cinéfilo');expect(row).to_be_visible();trigger=row.locator('.mm-admin-medal-trigger');expect(trigger).to_have_count(1);expect(trigger).to_have_text(messages['manageMedals']);assert trigger.evaluate("e=>getComputedStyle(e).whiteSpace==='nowrap'&&e.offsetHeight>=44&&e.scrollWidth<=e.clientWidth+1")
                        trigger.scroll_into_view_if_needed();row_height=row.bounding_box()['height'];assert not reads and not writes;shot(page,prefix+'-list')
                        trigger.click();dialog=page.locator('.mm-admin-medal-dialog');expect(dialog).to_be_visible();search=dialog.locator('input[type=search]');expect(search).to_be_focused();action=dialog.locator('.mm-admin-medal-change');expect(action).to_have_text(messages['grant']);assert len(reads)==1;assert abs(row.bounding_box()['height']-row_height)<=1
                        expect(dialog.locator('.mm-admin-medal-item')).to_have_count(1);search.fill('nonexistent');expect(dialog.locator('.mm-admin-medal-item')).to_have_count(0);expect(dialog.get_by_text(messages['medalEmpty'])).to_be_visible();search.fill('legacy');expect(dialog.locator('.mm-admin-medal-item')).to_have_count(1)
                        action.click();expect(dialog.get_by_text(messages['confirmGrant'].format(name='Outro cinéfilo'),exact=True)).to_be_visible();shot(page,prefix+'-confirm');dialog.get_by_role('button',name=messages['cancel'],exact=True).click();assert not writes
                        action.click();dialog.locator('.mm-admin-medal-confirm').click();expect(action).to_have_text(messages['revoke']);expect(dialog.get_by_text(messages['legacySaved'])).to_be_visible();assert len(writes)==1 and writes[-1]['body']=={'granted':True} and TARGET in writes[-1]['path'];shot(page,prefix+'-granted')
                        action.click();dialog.locator('.mm-admin-medal-confirm').click();expect(action).to_have_text(messages['grant']);assert len(writes)==2 and writes[-1]['body']=={'granted':False};page.keyboard.press('Escape');expect(dialog).to_have_count(0);expect(trigger).to_be_focused()
                        detail=page.get_by_role('button',name=account['manageUser'],exact=True);detail.click();expect(detail).to_have_attribute('aria-pressed','true');page.get_by_role('textbox',name=account['userEmail'],exact=True).fill('other@moviemux.test');page.get_by_role('button',name=account['findUser'],exact=True).click();expect(page.locator('.mm-admin-user-heading')).to_contain_text('Outro cinéfilo');detail_trigger=page.locator('.mm-admin-medal-trigger');expect(detail_trigger).to_have_count(1);detail_trigger.click();expect(dialog).to_be_visible();expect(dialog.locator('.mm-medal-account')).to_contain_text('Outro cinéfilo');expect(dialog.locator('.mm-admin-medal-change')).to_have_text(messages['grant']);shot(page,prefix+'-detail');page.keyboard.press('Escape');expect(dialog).to_have_count(0);assert len(writes)==2 and all(w['status']==204 for w in writes);assert not errors,errors
                        results.append({'locale':locale,'theme':theme,'width':width,'rowHeight':row_height,'reads':len(reads),'writes':len(writes),'listAndDetail':True,'passed':True})
                    except Exception as error:
                        page.screenshot(path=OUT/f'{prefix}-failure.png');results.append({'locale':locale,'theme':theme,'width':width,'error':str(error),'passed':False});raise
                    finally:ctx.close()
        browser.close()
finally:
    (OUT/'report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    for proc in procs:proc.terminate()
    for proc in procs:
        try:proc.wait(timeout=10)
        except subprocess.TimeoutExpired:proc.kill()
    for log in logs:log.close()
