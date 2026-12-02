"""Synthetic real-browser visible avatar preview; no production or account mutation."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2]; OUT=ROOT/'qa-artifacts'/'avatar-photo-preview'; OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3312'; API='http://127.0.0.1:3313'
FILM='/movies/collections/11111111-1111-4111-8111-111111111111/films/00000000-0000-4000-8000-000000000100'
im=Image.new('RGB',(256,256),'#203d69'); d=ImageDraw.Draw(im); d.ellipse((43,25,213,195),fill='#dca663'); d.rectangle((97,94,159,229),fill='#e8d7c4'); im.save(OUT/'photo.jpg',quality=85)
env={**os.environ,'HOST':'127.0.0.1','PORT':'3312','QA_API_PORT':'3313','QA_MOVIE_COUNT':'14','QA_RECOMMENDATIONS':'true','QA_PROFILE_AVATAR':'true','QA_SCOPED_AVATARS':'true','QA_PROGRESSION_LEVEL':'1','QA_AVATAR_JPEG_ONE':str(OUT/'photo.jpg'),'QA_AVATAR_JPEG_TWO':str(OUT/'photo.jpg'),'NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_PROFILE_AVATAR_ENABLED':'true','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{name}.log','w') for name in ('api','app')]
procs=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
results=[]
def external(url):
    u=urlparse(url); return f'{u.scheme}://{u.netloc}' not in (ORIGIN,API,'ws://127.0.0.1:3312') and u.scheme not in ('blob','about','data')
def block(route):
    if urlparse(route.request.url).hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
    else:route.abort()
def hydrate(page):page.wait_for_function("() => {const a=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(a)&&a.config.globalProperties?.$nuxt?.isHydrating!==true}")
try:
    for _ in range(150):
        try: urllib.request.urlopen(ORIGIN,timeout=1).close();break
        except Exception:time.sleep(.2)
    else:raise RuntimeError('Synthetic app unavailable')
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get('QA_CHROMIUM_EXECUTABLE') or None)
        for locale in ('pt-BR','en'):
            for theme in ('dark','light'):
                for width,height in ((320,720),(390,844),(430,932),(1440,900)):
                    prefix=f'{locale}-{theme}-{width}'
                    ctx=browser.new_context(viewport={'width':width,'height':height},has_touch=width<600,color_scheme=theme,service_workers='block',reduced_motion='reduce');ctx.route(external,block)
                    ctx.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}])
                    assert ctx.request.post(API+'/qa/avatar/reset').status==204
                    assert ctx.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}).ok
                    page=ctx.new_page();page.set_default_timeout(15000);errors=[];writes=[]
                    page.on('pageerror',lambda e:errors.append(str(e)))
                    page.on('request',lambda r:writes.append(r.url) if r.method!='GET' and ('/api/avatars/' in r.url or '/api/user/avatar' in r.url or '/api/recommendations' in r.url) else None)
                    def no_badges(route):
                        response=route.fetch();data=response.json()
                        for item in data['items']:
                            if 'counterpart' in item:item['counterpart']['progression_badge']=None
                            else:item['progression_badge']=None
                        route.fulfill(response=response,json=data)
                    page.route(ORIGIN+'/api/recommendations?*',no_badges);page.route(ORIGIN+'/api/recommendations/recipients*',no_badges)
                    try:
                        page.goto(ORIGIN+'/recommendations',wait_until='domcontentloaded');hydrate(page)
                        card=page.locator('.mm-recommendation-card');expect(card).to_be_visible()
                        thumbnail=card.locator('.mm-account-avatar img');expect(thumbnail).to_be_visible()
                        trigger=card.locator('.mm-avatar-preview-trigger');expect(trigger).to_be_visible();source=thumbnail.get_attribute('src')
                        assert source and source.startswith('/api/avatars/')
                        trigger.click(); modal=page.locator('dialog.mm-avatar-preview-dialog[open]');expect(modal).to_be_visible()
                        image=modal.locator('.mm-avatar-preview-content img');expect(image).to_have_attribute('src',source);expect(image).to_be_visible()
                        rect=modal.bounding_box(); assert rect and rect['x']>=0 and rect['y']>=0 and rect['x']+rect['width']<=width+1 and rect['y']+rect['height']<=height+1,rect
                        assert modal.evaluate("el=>getComputedStyle(el).backdropFilter.includes('blur')")
                        assert image.bounding_box()['width']>thumbnail.bounding_box()['width']
                        page.screenshot(path=OUT/f'{prefix}-viewport.png',animations='disabled'); modal.screenshot(path=OUT/f'{prefix}-modal.png',animations='disabled')
                        page.keyboard.press('Escape');expect(modal).not_to_be_visible();expect(trigger).to_be_focused()
                        trigger.click();expect(modal).to_be_visible();modal.locator('.mm-modal-header button').click();expect(modal).not_to_be_visible();expect(trigger).to_be_focused()
                        page.goto(ORIGIN+FILM,wait_until='domcontentloaded');hydrate(page);page.locator('.mm-recommend-media').click()
                        composer=page.locator('dialog[open]').filter(has=page.locator('.mm-recommend-form'));expect(composer).to_be_visible()
                        expect(composer.locator('.mm-account-avatar img')).to_be_visible();expect(composer.locator('.mm-avatar-preview-trigger')).to_have_count(0)
                        composer.locator('input[type=radio]').check();expect(composer.locator('input[type=radio]')).to_be_checked()
                        page.keyboard.press('Escape');expect(composer).not_to_be_visible()
                        assert not writes and not errors,(writes,errors)
                        results.append({'locale':locale,'theme':theme,'width':width,'sameSource':True,'escapedAndClosedFocus':True,'recipientOptOut':True,'writes':0,'passed':True})
                    except Exception as error:
                        page.screenshot(path=OUT/f'{prefix}-failure.png');results.append({'context':prefix,'error':str(error),'passed':False});raise
                    finally:page.unroute_all(behavior='wait');ctx.unroute_all(behavior='wait');ctx.close()
        browser.close()
finally:
    (OUT/'report.json').write_text(json.dumps(results,indent=2))
    for p in procs:p.terminate()
    for p in procs:
        try:p.wait(timeout=5)
        except subprocess.TimeoutExpired:p.kill()
    for log in logs:log.close()
