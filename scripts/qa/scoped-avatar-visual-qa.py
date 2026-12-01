"""Actual Chromium scoped peer photo projection; local fictional fixture only."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'qa-artifacts'/'scoped-avatars';OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3270'; API='http://127.0.0.1:3271'
HOME='/movies/collections/11111111-1111-4111-8111-111111111111'
PHOTO='/api/avatars/75000000-0000-4000-8000-000000000001'
for suffix,color in [('one','#2f5f83'),('two','#724a65')]:
    art=Image.new('RGB',(256,256),color);draw=ImageDraw.Draw(art)
    draw.ellipse((58,28,198,168),fill='#eac099');draw.rounded_rectangle((35,160,221,256),radius=35,fill='#80b7aa')
    art.save(OUT/f'peer-{suffix}.jpg',quality=85)
env={**os.environ,'HOST':'127.0.0.1','PORT':'3270','QA_API_PORT':'3271','QA_MOVIE_COUNT':'14','QA_CAST_ONLY':'true','QA_MEMBERSHIP_ONLY':'true','QA_IDENTITY_BADGES':'true','QA_PROFILE_AVATAR':'true','QA_SCOPED_AVATARS':'true','QA_AVATAR_JPEG_ONE':str(OUT/'peer-one.jpg'),'QA_AVATAR_JPEG_TWO':str(OUT/'peer-two.jpg'),'NUXT_PUBLIC_PROFILE_AVATAR_ENABLED':'true','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{x}.log','w') for x in ('api','app')]
processes=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
results=[]
def block(route):
    u=urlparse(route.request.url)
    if f'{u.scheme}://{u.netloc}' in (ORIGIN,API) or u.scheme in ('blob','about','data'):route.continue_()
    elif u.hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
    else:route.abort()
def hydrate(page):
    page.wait_for_function("""() => {const app=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(app)&&app.config.globalProperties?.$nuxt?.isHydrating!==true}""")
def check(page,surface,locale,theme,width,name):
    photo=surface.locator('.mm-account-avatar img');expect(photo).to_be_visible()
    expect(photo).to_have_attribute('src',PHOTO);photo.evaluate('el=>el.decode()')
    bounds=photo.bounding_box();assert bounds and bounds['width']>15 and bounds['width']<=44,bounds
    expect(page.locator('html')).to_have_attribute('data-theme',theme)
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
    surface.screenshot(path=OUT/f'{locale}-{theme}-{width}-{name}.png',animations='disabled')
    results.append({'locale':locale,'theme':theme,'width':width,'surface':name,'passed':True})
try:
    for _ in range(150):
        try:urllib.request.urlopen(ORIGIN,timeout=1).close();break
        except Exception:time.sleep(.2)
    else:raise RuntimeError('Synthetic app startup failed')
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        for locale in ('pt-BR','en'):
            account=json.loads((ROOT/'i18n'/'locales'/locale/'account.json').read_text())
            for theme in ('dark','light'):
                for width,height in ((390,844),(1440,900)):
                    context=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,service_workers='block')
                    context.route('**/*',block);context.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}])
                    assert context.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}).ok
                    page=context.new_page();page.set_default_timeout(15000)
                    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
                    page.goto(ORIGIN+HOME+'/films/00000000-0000-4000-8000-000000000100',wait_until='domcontentloaded');hydrate(page)
                    table=page.locator('.mm-rating-table');expect(table).to_be_visible()
                    marina=table.locator('tr').filter(has_text='Marina')
                    check(page,marina,locale,theme,width,'film-review')
                    expect(table.locator('tr').filter(has_text='Rafa').locator('.mm-account-avatar img')).to_have_count(0)
                    author=page.locator('.mm-movie-content p').filter(has_text='Alex').filter(has=page.locator('.mm-account-avatar')).first
                    check(page,author,locale,theme,width,'film-author')
                    page.goto(ORIGIN+HOME+'/films/00000000-0000-4000-8000-000000000101',wait_until='domcontentloaded');hydrate(page)
                    expect(page.locator('.mm-manual-reveal')).to_be_visible()
                    expect(page.locator('.mm-rating-table .mm-account-avatar img')).to_have_count(0)
                    page.goto(ORIGIN+HOME+'/settings',wait_until='domcontentloaded');hydrate(page)
                    page.locator('[aria-controls=collection-settings-members]').click()
                    roster=page.locator('.mm-member-roster');expect(roster).to_be_visible();roster.locator('button[aria-expanded]').click()
                    check(page,roster.locator('li').filter(has_text='Marina'),locale,theme,width,'film-roster')
                    page.locator('[aria-controls=collection-settings-admission]').click()
                    check(page,page.locator('.mm-admission-requests li').filter(has_text='Alex'),locale,theme,width,'film-waitlist')
                    page.goto(ORIGIN+'/adm',wait_until='domcontentloaded');hydrate(page)
                    tab=page.get_by_role('button',name=account['allUsers'],exact=True);tab.click()
                    expect(tab).to_have_attribute('aria-pressed','true')
                    admin=page.locator('table.mm-data-table tr').filter(has_text='Outro cinéfilo')
                    check(page,admin,locale,theme,width,'admin-list')
                    assert not errors,errors
                    context.close()
        browser.close()
finally:
    (OUT/'report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    for proc in processes:proc.terminate()
    for proc in processes:
        try:proc.wait(timeout=10)
        except subprocess.TimeoutExpired:proc.kill()
    for log in logs:log.close()
