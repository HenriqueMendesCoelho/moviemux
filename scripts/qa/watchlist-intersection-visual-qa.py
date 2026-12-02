"""Real Chromium owner-only review and selected watchlist cleanup; synthetic loopback."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'qa-artifacts'/'watchlist-intersection';OUT.mkdir(parents=True,exist_ok=True)
PORT=3250; ORIGIN=f'http://127.0.0.1:{PORT}'; API=f'http://127.0.0.1:{PORT+1}'
LIST='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; COLLECTION='11111111-1111-4111-8111-111111111111'; OTHER='22222222-2222-4222-8222-222222222222'
env={**os.environ,'HOST':'127.0.0.1','PORT':str(PORT),'QA_API_PORT':str(PORT+1),'QA_WATCHLIST_INTERSECTION':'true','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{name}.log','w') for name in ('fixture','app')]
procs=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
results=[]
def block(route):
    u=urlparse(route.request.url)
    if f'{u.scheme}://{u.netloc}' in (ORIGIN, API,f'ws://127.0.0.1:{PORT}') or u.scheme in ('blob','data','about'):route.continue_()
    elif u.hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
    else:route.abort()
def ready():
    for _ in range(150):
        try:urllib.request.urlopen(ORIGIN,timeout=1).close();return
        except Exception:time.sleep(.2)
    raise RuntimeError('Synthetic application did not become ready')
def choose_collection(page, modal, name):
    selector = modal.get_by_role('combobox')
    expect(selector).to_be_enabled()
    selector.click()
    panel = modal.get_by_role('listbox')
    expect(panel).to_be_visible()
    expect(panel.get_by_role('option')).to_have_count(3)
    panel.get_by_role('option', name=name, exact=True).click()
    expect(selector).to_have_attribute('aria-expanded','false')

def shot(page,modal,name):
    expect(modal).to_be_visible();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+2');assert modal.evaluate('el=>el.scrollWidth<=el.clientWidth+2');page.screenshot(path=str(OUT/f'{name}.png'),full_page=False,animations='disabled')
try:
    ready()
    with sync_playwright() as p:
        browser=p.chromium.launch()
        for locale in ('pt-BR','en'):
            labels=json.loads((ROOT/'i18n'/'locales'/locale/'library.json').read_text())
            for theme in ('dark','light'):
                for width,height in ((320,720),(390,844),(430,932),(1440,900)):
                    prefix=f'{locale}-{theme}-{width}'
                    ctx=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,has_touch=width<600,service_workers='block');ctx.route('**/*',block)
                    ctx.add_cookies([{'name':'theme','value':theme,'url':ORIGIN},{'name':'moviemux-language','value':locale,'url':ORIGIN}]);assert ctx.request.post(API+'/qa/watchlist-intersection/reset').status==204
                    assert ctx.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}).ok
                    page=ctx.new_page();page.set_default_timeout(15000);errors=[];writes=[];page.on('pageerror',lambda error:errors.append(str(error)))
                    def observe(response):
                        if '/intersection/remove' in response.url and response.request.method=='POST':writes.append({'status':response.status,'body':response.request.post_data_json})
                    page.on('response',observe)
                    try:
                        page.goto(ORIGIN+'/movie/watchlist/'+LIST,wait_until='domcontentloaded');page.wait_for_function("Boolean(document.querySelector('#__nuxt')?.__vue_app__) && document.querySelector('#__nuxt').__vue_app__.config.globalProperties?.$nuxt?.isHydrating!==true")
                        expect(page.locator('.mm-poster-slot')).to_have_count(4);page.locator('.mm-intersection-trigger').click();modal=page.locator('dialog[open]').filter(has=page.locator('.mm-intersection-dialog'));selector=modal.get_by_role('combobox');expect(selector).to_be_enabled()
                        expect(modal.locator('select')).to_have_count(0)
                        selector.press('ArrowDown')
                        panel=modal.get_by_role('listbox')
                        expect(panel).to_be_visible();expect(panel.get_by_role('option')).to_have_count(3)
                        geometry=panel.evaluate("e=>({radius:parseFloat(getComputedStyle(e).borderRadius),height:e.getBoundingClientRect().height,max:parseFloat(getComputedStyle(e).maxHeight),scroll:e.scrollWidth,client:e.clientWidth,blur:getComputedStyle(e).backdropFilter})")
                        assert geometry['radius']>=12 and geometry['height']<=geometry['max']+1 and geometry['scroll']<=geometry['client']+1 and 'blur' in geometry['blur'],geometry
                        shot(page,modal,prefix+'-picker')
                        page.keyboard.press('Escape');expect(panel).to_have_count(0);expect(modal).to_be_visible();expect(selector).to_be_focused()
                        selector.press('ArrowDown');expect(panel).to_be_visible()
                        page.keyboard.press('ArrowDown');page.keyboard.press('Enter')
                        expect(modal.locator('input[type=checkbox]')).to_have_count(2)
                        expect(modal.locator('.mm-intersection-poster')).to_have_count(2)
                        for poster in modal.locator('.mm-intersection-poster').all():
                            box=poster.bounding_box();assert box and box['width']>=39 and box['height']>=59,box
                        for button in modal.locator('.mm-intersection-toolbar button').all():
                            box=button.bounding_box();assert box and box['height']>=43.5,box
                            assert button.evaluate("e=>e.scrollWidth<=e.clientWidth+1 && getComputedStyle(e).whiteSpace==='nowrap'")
                            expect(button.locator('svg')).to_have_count(1)
                        toolbar=modal.locator('.mm-intersection-toolbar')
                        controls=toolbar.get_by_role('button')
                        expect(controls).to_have_count(2)
                        expect(controls.first).to_have_accessible_name(labels['intersectionSelectVisible'])
                        expect(controls.last).to_have_accessible_name(labels['intersectionClear'])
                        left,right=controls.evaluate_all("els=>els.map(e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})")
                        assert abs(left['y']-right['y'])<=1 and right['x']-(left['x']+left['width'])>=7.5,(left,right)
                        color=controls.first.evaluate("e=>getComputedStyle(e).color")
                        assert color==('rgb(36, 97, 63)' if theme=='light' else 'rgb(154, 213, 175)'),color
                        controls.first.click()
                        expect(modal.locator('input:checked')).to_have_count(2)
                        expect(controls.last).to_be_enabled()
                        assert controls.last.evaluate("e=>getComputedStyle(e).color===getComputedStyle(e.closest('.mm-intersection-dialog')).color")
                        controls.last.click()
                        expect(modal.locator('input:checked')).to_have_count(0)
                        shot(page,modal,prefix+'-review')
                        modal.locator('input[type=checkbox]').first.check();expect(modal.locator('.mm-intersection-picked')).to_have_count(1);shot(page,modal,prefix+'-selected');modal.locator('.mm-intersection-review').click();expect(modal.locator('.mm-intersection-confirm')).to_be_visible();shot(page,modal,prefix+'-confirmation');assert not writes
                        modal.get_by_role('button',name=labels['cancel'],exact=True).click();choose_collection(page,modal,'Clube de filmes');expect(modal.locator('input[type=checkbox]')).to_have_count(1);expect(modal.locator('input:checked')).to_have_count(0);choose_collection(page,modal,'Cinema da galera');expect(modal.locator('input[type=checkbox]')).to_have_count(2);modal.locator('input[type=checkbox]').first.check();modal.locator('.mm-intersection-review').click()
                        with page.expect_response(lambda r:'/intersection/remove' in r.url and r.request.method=='POST') as removed:modal.locator('.mm-intersection-remove').click()
                        assert removed.value.status==200;assert removed.value.request.post_data_json=={'tmdb_ids':[100]};expect(modal).to_have_count(0);expect(page.locator('.mm-poster-slot')).to_have_count(3);assert len(writes)==1
                        page.locator('.mm-intersection-trigger').click();expect(selector).to_be_enabled();choose_collection(page,modal,'Cinema da galera');expect(modal.locator('input[type=checkbox]')).to_have_count(1);shot(page,modal,prefix+'-remaining');assert not errors,errors
                        results.append({'locale':locale,'theme':theme,'width':width,'writes':writes,'passed':True})
                    except Exception:
                        page.screenshot(path=str(OUT/f'{prefix}-failure.png'),full_page=True);raise
                    finally:ctx.close()
        browser.close()
finally:
    (OUT/'report.json').write_text(json.dumps(results,indent=2))
    for proc in procs:proc.terminate()
    for proc in procs:
        try:proc.wait(timeout=10)
        except subprocess.TimeoutExpired:proc.kill()
    for log in logs:log.close()
