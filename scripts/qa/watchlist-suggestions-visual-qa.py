"""Actual Chromium bounded watchlist title suggestions, synthetic loopback only."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'qa-artifacts'/'watchlist-suggestions'; OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3260'; API='http://127.0.0.1:3261'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3260','QA_API_PORT':'3261',
     'QA_MOVIE_COUNT':'100','QA_WATCHLIST_SUGGESTIONS':'true',
     'NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,
     'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p',
     'NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{x}.log','w') for x in ('api','app')]
processes=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT)
           for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
results=[]
def ready():
    for _ in range(150):
        try:
            urllib.request.urlopen(ORIGIN,timeout=1).close()
            return
        except Exception: time.sleep(.2)
    raise RuntimeError('Synthetic app not ready')
def block(route):
    u=urlparse(route.request.url)
    if f'{u.scheme}://{u.netloc}' in (ORIGIN,API,'ws://127.0.0.1:3260') or u.scheme in ('data','about','blob'):
        route.continue_()
    elif u.hostname=='fonts.googleapis.com':
        route.fulfill(status=200,content_type='text/css',body='')
    else: route.abort()
try:
    ready()
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        for locale in ('pt-BR','en'):
            library=json.loads((ROOT/'i18n'/'locales'/locale/'library.json').read_text())
            for theme in ('dark','light'):
                for width,height in ((320,720),(390,844),(1440,900)):
                    context=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,
                                                has_touch=width<600,service_workers='block',reduced_motion='reduce')
                    context.route('**/*',block)
                    context.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}])
                    login=context.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}); assert login.ok
                    page=context.new_page(); page.set_default_timeout(15000); errors=[];writes=[]
                    page.on('pageerror',lambda e:errors.append(str(e)))
                    page.on('request',lambda r: writes.append(urlparse(r.url).path) if r.method in ('POST','PUT','DELETE','PATCH') and '/watchlist' in urlparse(r.url).path else None)
                    prefix=f'{locale}-{theme}-{width}'
                    try:
                        page.goto(ORIGIN+'/movie/watchlist/list-1',wait_until='domcontentloaded')
                        page.wait_for_function("""() => {const app=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(app)&&app.config.globalProperties?.$nuxt?.isHydrating!==true}""")
                        expect(page.locator('html')).to_have_attribute('data-theme',theme)
                        search=page.locator('#watchlist-search');expect(search).to_be_visible()
                        cards=page.locator('.mm-poster-grid .mm-poster-slot')
                        expect(cards).to_have_count(100)
                        box=page.locator('#watchlist-suggestions'); options=box.locator('[role=option]')
                        expect(page.locator('datalist')).to_have_count(0)
                        assert search.get_attribute('list') is None
                        search.focus();expect(box).to_have_count(0)
                        search.fill('fixture cinema')
                        expect(options).to_have_count(8);expect(cards).to_have_count(100)
                        expect(options.first).to_contain_text('memórias')
                        expect(search).to_have_attribute('aria-expanded','true')
                        panel=page.locator('.mm-watchlist-suggestions')
                        rect=panel.bounding_box();control=page.locator('.mm-toolbar-search-control').bounding_box()
                        assert rect and control and rect['x']>=0 and rect['y']>=0 and rect['x']+rect['width']<=width+1 and rect['y']+rect['height']<=height+1,(rect,control)
                        assert rect['width']<=control['width']+2 and rect['height']<=282,rect
                        style=panel.evaluate("e=>({filter:getComputedStyle(e,'::before').backdropFilter,background:getComputedStyle(e,'::before').backgroundColor})")
                        assert 'blur(' in style['filter'],style
                        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
                        page.screenshot(path=OUT/f'{prefix}-open.png',animations='disabled')
                        search.press('ArrowDown');expect(search).to_have_attribute('aria-activedescendant','watchlist-option-0')
                        search.press('ArrowUp');expect(search).to_have_attribute('aria-activedescendant','watchlist-option-7')
                        expect(options.last).to_have_attribute('aria-selected','true')
                        search.press('Enter');expect(box).to_have_count(0);expect(cards).to_have_count(1)
                        expect(search).to_have_value('Cinema de demonstração 008')
                        search.fill('fixture cinema');expect(options).to_have_count(8)
                        search.press('Escape');expect(box).to_have_count(0);expect(cards).to_have_count(100)
                        search.fill('fixture cinema ');expect(options).to_have_count(8)
                        if width<600: options.nth(1).tap()
                        else: options.nth(1).click()
                        expect(box).to_have_count(0);expect(cards).to_have_count(1)
                        expect(search).to_have_value('Cinema de demonstração 002')
                        search.fill('unknown title');expect(box).to_have_count(0);expect(cards).to_have_count(0)
                        page.get_by_role('button',name=library['clearSearch']).click()
                        expect(search).to_be_focused();expect(search).to_have_value('');expect(cards).to_have_count(100)
                        expect(box).to_have_count(0)
                        search.fill('fixture cinema');expect(options).to_have_count(8)
                        search.press('Tab');expect(box).to_have_count(0)
                        assert not writes,writes
                        assert not errors,errors
                        results.append({'locale':locale,'theme':theme,'width':width,'count':100,'maxSuggestions':8,'bounds':rect,'glass':style,'writes':len(writes),'passed':True})
                    except Exception as e:
                        page.screenshot(path=OUT/f'{prefix}-failure.png')
                        results.append({'locale':locale,'theme':theme,'width':width,'passed':False,'error':str(e)})
                        raise
                    finally: context.close()
        browser.close()
finally:
    (OUT/'report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    for proc in processes: proc.terminate()
    for proc in processes:
        try: proc.wait(timeout=10)
        except subprocess.TimeoutExpired: proc.kill()
    for log in logs: log.close()
