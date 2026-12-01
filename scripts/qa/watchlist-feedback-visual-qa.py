"""Actual synthetic Chromium watchlist feedback over native movie modals."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'qa-artifacts'/'watchlist-feedback';OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3280'; API='http://127.0.0.1:3281'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3280','QA_API_PORT':'3281','QA_MOVIE_COUNT':'14','QA_WATCHLIST_FEEDBACK':'true','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{x}.log','w') for x in ('api','app')]
processes=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
results=[]
def block(route):
    u=urlparse(route.request.url)
    if f'{u.scheme}://{u.netloc}' in (ORIGIN,API,'ws://127.0.0.1:3280') or u.scheme in ('blob','about','data'):route.continue_()
    elif u.hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
    else:route.abort()
def hydrate(page):
    page.wait_for_function("""() => {const app=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(app)&&app.config.globalProperties?.$nuxt?.isHydrating!==true}""")
def metrics(context):return context.request.get(API+'/qa/watchlist-feedback/metrics').json()['writes']
def check_header(page,width):
    header=page.locator('.mm-summary-dialog .mm-modal-header')
    expect(header).to_be_visible()
    if width<=430:
        for button in header.locator(':scope > button, :scope > .mm-popup-disclosure > button').all():
            style=button.evaluate("""e=>({whiteSpace:getComputedStyle(e).whiteSpace,width:e.clientWidth,scroll:e.scrollWidth,height:e.getBoundingClientRect().height})""")
            assert style['whiteSpace']=='nowrap' and style['scroll']<=style['width']+2 and style['height']>=43,style
            rect=button.bounding_box();assert rect and rect['x']>=0 and rect['x']+rect['width']<=width,rect
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
def open_picker(page,film,width):
    page.goto(ORIGIN+'/movie/discover?movie='+str(film),wait_until='domcontentloaded');hydrate(page)
    modal=page.locator('.mm-summary-dialog[open]');expect(modal).to_be_visible()
    check_header(page,width)
    disclosure=modal.locator('.mm-summary-watchlists');disclosure.locator('.mm-popup-disclosure-trigger').click()
    menu=disclosure.locator('.mm-watchlist-menu')
    target=menu.get_by_role('button').first;expect(target).to_be_enabled()
    assert menu.evaluate('el=>el.scrollWidth<=el.clientWidth+2')
    return modal,disclosure,target
def toast(page,kind,text,width,height):
    notice=page.locator('.mm-active-notifications .mm-notice.'+kind).filter(has_text=text)
    expect(notice).to_be_visible()
    panel=page.locator('.mm-active-notifications')
    assert panel.evaluate("el=>el.matches(':popover-open') && Boolean(el.closest('dialog[open]'))")
    rect=notice.bounding_box();assert rect and rect['x']>=0 and rect['y']>=0 and rect['x']+rect['width']<=width+1 and rect['y']+rect['height']<=height+1,rect
    assert notice.evaluate("""el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}""")
    return notice
try:
    for _ in range(150):
        try:urllib.request.urlopen(ORIGIN,timeout=1).close();break
        except Exception:time.sleep(.2)
    else:raise RuntimeError('Synthetic app unavailable')
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        for locale in ('pt-BR','en'):
            catalog=json.loads((ROOT/'i18n'/'locales'/locale/'catalog.json').read_text())
            for theme in ('dark','light'):
                for width,height in ((320,720),(390,844),(430,932),(1440,900)):
                    prefix=f'{locale}-{theme}-{width}'
                    context=browser.new_context(viewport={'width':width,'height':height},has_touch=width<600,color_scheme=theme,service_workers='block',reduced_motion='reduce')
                    context.route('**/*',block);context.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}])
                    assert context.request.post(API+'/qa/watchlist-feedback/reset').status==204
                    assert context.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}).ok
                    page=context.new_page();page.set_default_timeout(15000)
                    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
                    try:
                        modal,disclosure,target=open_picker(page,104,width)
                        expect(page.locator('html')).to_have_attribute('data-theme',theme)
                        page.screenshot(path=OUT/f'{prefix}-before.png')
                        if width<600:target.tap()
                        else:target.click()
                        expect(target).to_have_attribute('aria-busy','true')
                        expect(target).to_be_disabled()
                        expect(target).to_contain_text(catalog['savingToList'])
                        expect(target).not_to_contain_text(catalog['alreadyAdded'])
                        expect(target).to_contain_text(catalog['alreadyAdded'],timeout=10000)
                        expect(target).to_be_disabled()
                        expect(disclosure.locator('.mm-popup-disclosure-trigger')).to_have_attribute('aria-expanded','true')
                        notice=toast(page,'success',catalog['addedToList'],width,height)
                        assert metrics(context)==1
                        page.screenshot(path=OUT/f'{prefix}-confirmed.png')
                        expect(target.locator('.mm-watchlist-name')).to_have_css('white-space','nowrap')
                        expect(target.locator('.mm-watchlist-added')).to_have_css('white-space','nowrap')
                        assert target.evaluate('el=>el.scrollWidth<=el.clientWidth+2')
                        notice.locator('button').last.click()
                        expect(modal).to_be_visible()
                        expect(page.locator('.mm-discover-card').filter(has=page.locator('a[href="/movie/discover?movie=104"]')).locator('.mm-saved-badge')).to_have_count(1)
                        modal,disclosure,target=open_picker(page,105,width)
                        if width<600:target.tap()
                        else:target.click()
                        failure=toast(page,'error',catalog['addFailed'],width,height)
                        expect(target).to_be_enabled();expect(target).not_to_contain_text(catalog['alreadyAdded'])
                        expect(disclosure.locator('.mm-popup-disclosure-trigger')).to_have_attribute('aria-expanded','true')
                        assert metrics(context)==2
                        expect(page.locator('.mm-active-notifications .mm-notice.success')).to_have_count(0)
                        page.screenshot(path=OUT/f'{prefix}-failure-visible.png')
                        assert not errors,errors
                        results.append({'locale':locale,'theme':theme,'width':width,'writes':2,'confirmed':1,'rejected':1,'modalTopLayer':True,'oneLineLabels':width<=430,'passed':True})
                    except Exception as e:
                        page.screenshot(path=OUT/f'{prefix}-unexpected.png')
                        results.append({'locale':locale,'theme':theme,'width':width,'passed':False,'error':str(e)})
                        raise
                    finally:context.close()
        browser.close()
finally:
    (OUT/'report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    for proc in processes:proc.terminate()
    for proc in processes:
        try:proc.wait(timeout=10)
        except subprocess.TimeoutExpired:proc.kill()
    for log in logs:log.close()
