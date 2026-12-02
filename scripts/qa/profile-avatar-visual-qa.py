"""Actual Chromium profile photo lifecycle against local synthetic fixture only."""
import base64,io,json,os,secrets,subprocess,time,urllib.request
from pathlib import Path
from urllib.parse import urlparse
from PIL import Image,ImageDraw,ImageChops,ImageStat
from playwright.sync_api import sync_playwright,expect
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'qa-artifacts'/'profile-avatar';OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3190';API='http://127.0.0.1:3191'
def synthetic(color,accent):
    im=Image.new('RGB',(600,300),color);draw=ImageDraw.Draw(im);draw.ellipse((210,56,390,236),fill=accent);draw.rectangle((280,108,320,256),fill='#e8d7c4')
    return im
first=synthetic('#203d69','#dca663');second=synthetic('#326759','#ccb2da')
first.crop((150,0,450,300)).resize((256,256)).save(OUT/'processed-one.jpg',quality=83)
second.crop((150,0,450,300)).resize((256,256)).save(OUT/'processed-two.jpg',quality=83)
def encoded(im,format):
    data=io.BytesIO();im.save(data,format=format);return data.getvalue()
png=encoded(first,'PNG');jpeg=encoded(second,'JPEG')
env={**os.environ,'HOST':'127.0.0.1','PORT':'3190','QA_API_PORT':'3191','QA_MOVIE_COUNT':'14','QA_PROFILE_AVATAR':'true','QA_AVATAR_CROP':'true','QA_RECOMMENDATIONS':'true','QA_FRIENDSHIPS':'true','QA_AVATAR_JPEG_ONE':str(OUT/'processed-one.jpg'),'QA_AVATAR_JPEG_TWO':str(OUT/'processed-two.jpg'),'NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
results=[];errors=[];stage='startup'
fixture_log=open(OUT/'fixture.log','w');fixture=subprocess.Popen(['node','scripts/qa/collections-mock-api.ts'],cwd=ROOT,env=env,stdout=fixture_log,stderr=subprocess.STDOUT)
app=None;app_log=None
def stop_app():
    global app,app_log
    if app:
        app.terminate();app.wait(timeout=15);app=None
    if app_log:app_log.close();app_log=None
def start_app(flag):
    global app,app_log
    e={**env};e.pop('NUXT_PUBLIC_PROFILE_AVATAR_ENABLED',None)
    if flag:e['NUXT_PUBLIC_PROFILE_AVATAR_ENABLED']='true'
    app_log=open(OUT/f'app-{flag}.log','w')
    app=subprocess.Popen(['node','.output/server/index.mjs'],cwd=ROOT,env=e,stdout=app_log,stderr=subprocess.STDOUT)
    for _ in range(150):
        try:urllib.request.urlopen(ORIGIN,timeout=1).close();return
        except Exception:time.sleep(.2)
    raise RuntimeError('Synthetic app startup failed')
def block(route):
    u=urlparse(route.request.url)
    if f'{u.scheme}://{u.netloc}' in (ORIGIN,API) or u.scheme in ('blob','about','data'):route.continue_()
    elif u.hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
    else:route.abort()
def hydrate(page):page.wait_for_function("() => Boolean(document.querySelector('#__nuxt')?.__vue_app__)")
def shot(page,locale,theme,width,name,surface):
    expect(surface).to_be_visible();surface.scroll_into_view_if_needed();page.wait_for_timeout(120)
    expect(page.locator('html')).to_have_attribute('data-theme',theme)
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+2'),name
    assert surface.evaluate('el=>el.scrollWidth<=el.clientWidth+2'),name
    page.screenshot(path=OUT/f'{locale}-{theme}-{width}-{name}.png',full_page=True,animations='disabled')
    results.append({'locale':locale,'theme':theme,'width':width,'surface':name,'passed':True})
def login(ctx):
    response=ctx.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN,'Content-Type':'application/json'},data={'email':'demo@moviemux.test','password':'fictional-test-only'})
    assert response.ok,response.status
    return response.json()
def context(browser,locale,theme,width,height):
    ctx=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,service_workers='block',has_touch=width<700)
    ctx.route('**/*',block);ctx.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}])
    assert ctx.request.post(API+'/qa/avatar/reset').status==204
    return ctx
try:
    with sync_playwright() as p:
        browser=p.chromium.launch()
        start_app(False)
        ctx=context(browser,'pt-BR','dark',390,844);login(ctx)
        page=ctx.new_page();requests=[]
        page.on('request',lambda r:requests.append(urlparse(r.url).path) if '/api/user/avatar' in r.url or '/api/avatars/' in r.url else None)
        page.goto(ORIGIN+'/profile',wait_until='domcontentloaded');hydrate(page)
        page.get_by_role('button',name='Meus dados',exact=True).click()
        expect(page.locator('.mm-profile-avatar')).to_have_count(0)
        assert ctx.request.get(ORIGIN+'/api/user/avatar').json()=={'enabled':False,'avatar_url':None}
        assert not requests and ctx.request.get(API+'/qa/avatar/metrics').json()=={'calls':0,'writes':0}
        ctx.close();stop_app()
        results.append({'surface':'default-off','passed':True})
        start_app(True)
        for locale in ('pt-BR','en'):
            labels=json.loads((ROOT/'i18n'/'locales'/locale/'profile-avatar.json').read_text())
            account=json.loads((ROOT/'i18n'/'locales'/locale/'account.json').read_text())
            components=json.loads((ROOT/'i18n'/'locales'/locale/'components.json').read_text())
            for theme in ('dark','light'):
                for width,height in ((320,800),(390,844),(1440,900)):
                    ctx=context(browser,locale,theme,width,height);login(ctx)
                    page=ctx.new_page();page.set_default_timeout(15000);page.on('pageerror',lambda e:errors.append(str(e)))
                    stage='profile'
                    page.goto(ORIGIN+'/profile',wait_until='domcontentloaded');hydrate(page)
                    page.get_by_role('button',name=account['myDetails'],exact=True).click()
                    panel=page.locator('.mm-profile-avatar');expect(panel).to_be_visible()
                    field=panel.locator('input[type=file]');expect(field).to_be_enabled()
                    save=panel.locator('button[type=submit]');expect(save).to_be_disabled()
                    assert 'image/avif' in field.get_attribute('accept')
                    field.set_input_files({'name':'invalid.svg','mimeType':'image/svg+xml','buffer':b'<svg/>'})
                    expect(panel.get_by_role('alert')).to_have_text(labels['invalidType']);expect(save).to_be_disabled()
                    field.set_input_files({'name':'oversized.png','mimeType':'image/png','buffer':b'0'*1000001})
                    expect(panel.get_by_role('alert')).to_have_text(labels['invalidSize']);expect(save).to_be_disabled()
                    assert ctx.request.get(API+'/qa/avatar/metrics').json()['writes']==0
                    stage='preview-upload'
                    field.set_input_files({'name':'synthetic.png','mimeType':'image/png','buffer':png})
                    preview=panel.locator('canvas.mm-avatar-crop-canvas');expect(preview).to_be_visible();expect(save).to_be_enabled()
                    pixel=lambda: preview.evaluate("el=>el.toDataURL('image/png')")
                    initial=pixel()
                    zoom=panel.locator('input[type=range]');zoom.focus();zoom.press('Home')
                    for _ in range(10):zoom.press('ArrowRight')
                    page.wait_for_function("(v)=>document.querySelector('canvas.mm-avatar-crop-canvas').toDataURL('image/png')!==v",arg=initial)
                    zoomed=pixel()
                    preview.focus();preview.press('ArrowRight')
                    page.wait_for_function("(v)=>document.querySelector('canvas.mm-avatar-crop-canvas').toDataURL('image/png')!==v",arg=zoomed)
                    moved=pixel()
                    preview.scroll_into_view_if_needed();box=preview.bounding_box();x=box['x']+box['width']/2;y=box['y']+box['height']/2
                    if width<700:
                        cdp=ctx.new_cdp_session(page)
                        cdp.send('Input.dispatchTouchEvent',{'type':'touchStart','touchPoints':[{'x':x,'y':y}]})
                        cdp.send('Input.dispatchTouchEvent',{'type':'touchMove','touchPoints':[{'x':x+30,'y':y-20}]})
                        cdp.send('Input.dispatchTouchEvent',{'type':'touchEnd','touchPoints':[]})
                    else:
                        page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+30,y-20,steps=5);page.mouse.up()
                    page.wait_for_function("(v)=>document.querySelector('canvas.mm-avatar-crop-canvas').toDataURL('image/png')!==v",arg=moved)
                    shot(page,locale,theme,width,'crop-preview',panel)
                    # Reset must restore exact original pixels and cancel must write nothing.
                    panel.get_by_role('button',name=labels['resetCrop']).click();expect(zoom).to_have_value('1')
                    page.wait_for_function("(v)=>document.querySelector('canvas.mm-avatar-crop-canvas').toDataURL('image/png')===v",arg=initial)
                    panel.get_by_role('button',name=labels['cancel'],exact=True).click();expect(preview).to_have_count(0);expect(save).to_be_disabled()
                    assert ctx.request.get(API+'/qa/avatar/metrics').json()['writes']==0
                    field.set_input_files({'name':'synthetic.png','mimeType':'image/png','buffer':png});expect(preview).to_be_visible();expect(save).to_be_enabled()
                    zoom.focus();zoom.press('Home')
                    for _ in range(12):zoom.press('ArrowRight')
                    preview.focus();preview.press('ArrowLeft');page.wait_for_timeout(100)
                    expected=Image.open(io.BytesIO(base64.b64decode(pixel().split(',')[1]))).convert('RGB')
                    shot(page,locale,theme,width,'crop-confirm',panel)
                    with page.expect_response(lambda r:r.url.endswith('/api/user/avatar') and r.request.method=='PUT') as sent:save.click()
                    assert sent.value.status==200 and sent.value.request.headers['content-type']=='image/jpeg'
                    uploaded=Image.open(io.BytesIO(sent.value.request.post_data_buffer)).convert('RGB');assert uploaded.size==(256,256)
                    assert max(ImageStat.Stat(ImageChops.difference(expected,uploaded)).mean)<4
                    assert len(sent.value.request.post_data_buffer)<=1_000_000
                    first_path=sent.value.json()['avatar_url']
                    own=panel.locator('.mm-profile-avatar-current img');expect(own).to_have_attribute('src','/api'+first_path)
                    own.evaluate("el=>el.decode()");expect(panel.get_by_role('status')).to_have_text(labels['saved'])
                    assert ctx.request.get(ORIGIN+'/api'+first_path).body()==sent.value.request.post_data_buffer
                    shot(page,locale,theme,width,'saved',panel)
                    stage='replace'
                    field.set_input_files({'name':'replacement.jpg','mimeType':'image/jpeg','buffer':jpeg})
                    expect(save).to_be_enabled()
                    with page.expect_response(lambda r:r.url.endswith('/api/user/avatar') and r.request.method=='PUT') as sent:save.click()
                    assert sent.value.status==200 and sent.value.request.headers['content-type']=='image/jpeg'
                    assert Image.open(io.BytesIO(sent.value.request.post_data_buffer)).size==(256,256)
                    second_path=sent.value.json()['avatar_url'];assert second_path!=first_path
                    expect(own).to_have_attribute('src','/api'+second_path);own.evaluate("el=>el.decode()")
                    denied=ctx.request.get(ORIGIN+'/api'+first_path);assert denied.status==404
                    stage='remove'
                    panel.get_by_role('button',name=labels['remove'],exact=True).click()
                    dialog=page.locator('dialog[open]');expect(dialog).to_be_visible()
                    shot(page,locale,theme,width,'remove-confirm',dialog)
                    with page.expect_response(lambda r:r.url.endswith('/api/user/avatar') and r.request.method=='DELETE') as removed:
                        dialog.get_by_role('button',name=components['confirm'],exact=True).click()
                    assert removed.value.status==200 and removed.value.json()['avatar_url'] is None
                    expect(own).to_have_count(0);expect(panel.get_by_role('status')).to_have_text(labels['removed'])
                    assert ctx.request.get(API+'/qa/avatar/metrics').json()['writes']==3
                    assert ctx.request.get(ORIGIN+'/api'+second_path).status==404
                    shot(page,locale,theme,width,'removed-fallback',panel)
                    stage='peer-surfaces'
                    page.goto(ORIGIN+'/recommendations',wait_until='domcontentloaded');hydrate(page)
                    card=page.locator('.mm-recommendation-card');expect(card).to_be_visible()
                    peer=card.locator('.mm-recommendation-avatar img');expect(peer).to_have_count(1);expect(peer).to_have_attribute('src','/api/avatars/75000000-0000-4000-8000-000000000001');peer.evaluate("el=>el.decode()")
                    expect(card.locator('.mm-identity-badge-art')).to_have_count(2)
                    shot(page,locale,theme,width,'peer-recommendation',card)
                    page.goto(ORIGIN+'/friends',wait_until='domcontentloaded');hydrate(page)
                    friend=page.locator('.mm-friend-card').filter(has_text='João QA');expect(friend).to_be_visible()
                    peer=friend.locator('.mm-friend-avatar img');expect(peer).to_have_count(1);peer.evaluate("el=>el.decode()")
                    shot(page,locale,theme,width,'peer-friend',friend)
                    ctx.close()
        browser.close()
    assert not errors,errors
except Exception as e:
    results.append({'stage':stage,'error':str(e),'passed':False})
    if 'page' in locals():
        try:page.screenshot(path=OUT/'failure.png',full_page=True,animations='disabled')
        except Exception:pass
    raise
finally:
    (OUT/'report.json').write_text(json.dumps({'results':results,'page_errors':errors},ensure_ascii=False,indent=2))
    stop_app();fixture.terminate();fixture.wait(timeout=15);fixture_log.close()
