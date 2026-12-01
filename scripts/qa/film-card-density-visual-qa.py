"""Exact natural route film density preference and actual Chromium geometry, synthetic loopback only."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2]; OUT=ROOT/'qa-artifacts'/'film-card-density'; OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3270'; API='http://127.0.0.1:3271'; HOME='/movies/collections/11111111-1111-4111-8111-111111111111'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3270','QA_API_PORT':'3271','QA_MOVIE_COUNT':'35','QA_LONG_TITLES':'true','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_PUBLIC_LEGACY_FILM_HANDOFF_ENABLED':'false','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{x}.log','w') for x in ('api','app')]; processes=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
results=[]
def ready():
    for _ in range(150):
        try:urllib.request.urlopen(ORIGIN,timeout=1).close();return
        except Exception:time.sleep(.2)
    raise RuntimeError('Synthetic app not ready')
def block(route):
    u=urlparse(route.request.url)
    if f'{u.scheme}://{u.netloc}' in (ORIGIN,API,'ws://127.0.0.1:3270') or u.scheme in ('data','about','blob'):route.continue_()
    elif u.hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
    else:route.abort()
def grid_state(page,mode,width):
    grid=page.locator('.mm-film-grid').filter(has=page.locator('.mm-poster-card,.mm-discover-card')).first
    expect(grid).to_be_visible(); assert grid.locator('.mm-poster-card,.mm-discover-card').count()>=3
    expect(page.locator('.mm-density-toggle')).to_have_attribute('aria-pressed','true' if mode=='compact' else 'false')
    if mode=='compact':expect(grid).to_have_class(__import__('re').compile('mm-compact'))
    else:expect(grid).not_to_have_class(__import__('re').compile('mm-compact'))
    column_count=grid.evaluate("el=>getComputedStyle(el).gridTemplateColumns.trim().split(/\\s+/).length")
    if width<=700:assert column_count==(3 if mode=='compact' else 2),(width,mode,column_count)
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+2'),(page.url,width,mode)
    toggle=page.locator('.mm-density-toggle');assert toggle.evaluate("el=>el.offsetHeight>=44&&el.scrollWidth<=el.clientWidth+1&&getComputedStyle(el).whiteSpace==='nowrap'")
    assert grid.locator('.mm-context-trigger').first.evaluate('el=>el.getBoundingClientRect().width>=43&&el.getBoundingClientRect().height>=43')
    return column_count

def load(page,path):
    page.goto(ORIGIN+path,wait_until='domcontentloaded');page.wait_for_function("""() => {const a=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(a)&&a.config.globalProperties?.$nuxt?.isHydrating!==true}""")
    expect(page.locator('.mm-density-toggle')).to_be_visible();expect(page.locator('.mm-film-grid .mm-context-trigger').first).to_be_visible()

def shot(page,name,focus_grid=False):
    toggle=page.locator('.mm-density-toggle');toggle.scroll_into_view_if_needed()
    if focus_grid: toggle.evaluate("e=>window.scrollTo(0,Math.max(0,e.getBoundingClientRect().top+scrollY-90))")
    page.screenshot(path=OUT/f'{name}.png',animations='disabled')
try:
    ready()
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        for locale in ('pt-BR','en'):
            for theme in ('dark','light'):
                for width,height in ((320,720),(390,844),(1440,900)):
                    context=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,has_touch=width<600,service_workers='block',reduced_motion='reduce');context.route('**/*',block)
                    context.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}]);assert context.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}).ok
                    page=context.new_page();page.set_default_timeout(15000);errors=[];writes=[];page.on('pageerror',lambda e:errors.append(str(e)))
                    page.on('request',lambda r:writes.append(urlparse(r.url).path) if r.method in ('POST','PUT','DELETE','PATCH') and ('/wishlist' in r.url or '/rankings/' in r.url or '/movies/collections/' in r.url) else None)
                    prefix=f'{locale}-{theme}-{width}';columns={}
                    try:
                        load(page,HOME);expect(page.locator('html')).to_have_attribute('data-theme',theme)
                        before=grid_state(page,'comfortable',width);page.locator('.mm-density-toggle').click();after=grid_state(page,'compact',width);assert after>before;columns['collection']=[before,after];shot(page,prefix+'-collection-compact',True)
                        load(page,'/movie/discover');after=grid_state(page,'compact',width);shot(page,prefix+'-discover-compact');shot(page,prefix+'-discover-grid',True);page.locator('.mm-density-toggle').click();before=grid_state(page,'comfortable',width);assert after>before;columns['discover']=[before,after];shot(page,prefix+'-discover-comfortable');page.locator('.mm-density-toggle').click();grid_state(page,'compact',width)
                        load(page,'/movie/watchlist/list-1');after=grid_state(page,'compact',width);
                        if width<=700:
                            control_width=page.locator('.mm-toolbar-search-control').bounding_box()['width']
                            input_width=page.locator('#watchlist-search').bounding_box()['width']
                            assert control_width>=width-90 and input_width>=control_width*.7,(width,control_width,input_width)
                            columns['watchlist-search-width']=[control_width,input_width]
                        shot(page,prefix+'-watchlist-compact');page.locator('.mm-density-toggle').click();before=grid_state(page,'comfortable',width);assert after>before;columns['watchlist']=[before,after];page.locator('.mm-density-toggle').click()
                        page.locator('.mm-reorder-entry').click();expect(page.locator('.mm-density-toggle')).to_have_count(0);expect(page.locator('.mm-reorder-grid')).not_to_have_class(__import__('re').compile('mm-compact'));expect(page.locator('.mm-reorder-grid')).to_be_visible()
                        library=json.loads((ROOT/'i18n'/'locales'/locale/'library.json').read_text());page.get_by_role('button',name=library['cancel'],exact=True).click();grid_state(page,'compact',width);page.reload(wait_until='domcontentloaded');expect(page.locator('.mm-density-toggle')).to_have_attribute('aria-pressed','true');grid_state(page,'compact',width)
                        load(page,'/home');after=grid_state(page,'compact',width);page.locator('.mm-density-toggle').click();before=grid_state(page,'comfortable',width);assert after>before;columns['legacy-home']=[before,after];page.locator('.mm-density-toggle').click();grid_state(page,'compact',width)
                        load(page,HOME);grid_state(page,'compact',width);assert not writes,writes;assert not errors,errors
                        results.append({'locale':locale,'theme':theme,'width':width,'columns':columns,'passed':True})
                    except Exception as error:
                        page.screenshot(path=OUT/f'{prefix}-failure.png');results.append({'locale':locale,'theme':theme,'width':width,'passed':False,'error':str(error)});raise
                    finally:context.close()
        browser.close()
finally:
    (OUT/'report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    for proc in processes:proc.terminate()
    for proc in processes:
        try:proc.wait(timeout=10)
        except subprocess.TimeoutExpired:proc.kill()
    for log in logs:log.close()
