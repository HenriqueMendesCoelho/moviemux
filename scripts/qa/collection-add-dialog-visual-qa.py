"""Real Chromium contextual collection add overlay, synthetic loopback only."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'qa-artifacts'/'collection-add-dialog';OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3300';API='http://127.0.0.1:3301'
HOME='/movies/collections/11111111-1111-4111-8111-111111111111'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3300','QA_API_PORT':'3301','QA_MOVIE_COUNT':'35','QA_LONG_TITLES':'true','QA_COLLECTION_ADD_DIALOG':'true','QA_COLLECTION_ADD_REFRESH':'true','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_PUBLIC_RANKING_TMDB_PICKER_ENABLED':'true','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{name}.log','w') for name in ('api','app')]
processes=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
results=[]
def block(route):
    u=urlparse(route.request.url)
    if f'{u.scheme}://{u.netloc}' in (ORIGIN,API) or u.scheme in ('blob','about','data'):route.continue_()
    elif u.hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
    else:route.abort()
def hydrate(page):page.wait_for_function("() => {const app=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(app)&&app.config.globalProperties?.$nuxt?.isHydrating!==true}")
def go(page,path):
    r=page.goto(ORIGIN+path,wait_until='domcontentloaded');assert r and r.ok;hydrate(page)
def dialog(page):return page.locator('dialog.mm-collection-add-dialog')
def confirm(page):return page.locator('dialog.mm-modal-strong[open]')
def form(page):return dialog(page).locator('.mm-catalog-search')
def opened(page):
    expect(dialog(page)).to_be_visible();expect(form(page)).to_be_visible()
    expect(page).to_have_url(ORIGIN+HOME+'?add=1')
def closed(page):
    expect(dialog(page)).not_to_be_visible();expect(confirm(page)).to_have_count(0)
    expect(page).to_have_url(ORIGIN+HOME)
    assert page.evaluate('window.__collectionProbe===document.querySelector(".mm-poster-grid")')
def open_header(page):
    page.locator('.mm-home-add').click();opened(page)
def x(page):dialog(page).locator(':scope > .mm-modal-content > .mm-modal-header > button').click()
def search(page,text):
    form(page).locator('input').fill(text);form(page).locator('button[type=submit]').click()
def shot(page,prefix,phase):
    rect=dialog(page).evaluate('e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,view:innerWidth,height:innerHeight,bg:s.backgroundColor,blur:s.backdropFilter}}')
    assert rect['left']>=0 and rect['right']<=rect['view'] and rect['top']>=0 and rect['bottom']<=rect['height']+1 and 'blur(' in rect['blur'],rect
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    header=dialog(page).evaluate(r"""e=>{const h=e.querySelector(':scope > .mm-modal-content > .mm-modal-header'),body=e.querySelector('.mm-collection-add-body'),a=h.querySelector('h2').getBoundingClientRect(),b=h.querySelector('button').getBoundingClientRect(),hs=getComputedStyle(h),br=body.getBoundingClientRect();return {title:a.top+a.height/2,close:b.top+b.height/2,w:b.width,h:b.height,bg:hs.backgroundColor,blur:hs.backdropFilter,radius:hs.borderRadius,bodyTop:br.top,headerBottom:h.getBoundingClientRect().bottom,scrollable:body.scrollHeight>body.clientHeight}}""")
    assert header['w']>=43.5 and header['h']>=43.5 and abs(header['title']-header['close'])<=2,header
    assert header['bg']=='rgba(0, 0, 0, 0)' and header['blur']=='none' and header['radius']=='0px' and header['bodyTop']>=header['headerBottom'],header
    if header['scrollable']:
        body=dialog(page).locator('.mm-collection-add-body')
        body.evaluate('e=>e.scrollTop=e.scrollHeight')
        assert body.evaluate('e=>e.scrollTop')>0
        close=dialog(page).locator(':scope > .mm-modal-content > .mm-modal-header > button').bounding_box()
        assert close and close['y']>=rect['top']-1 and close['y']+close['height']<=rect['bottom']+1 and abs(close['y']+close['height']/2-header['close'])<=1,close
        page.screenshot(path=OUT/f'{prefix}-{phase}-scrolled.png',animations='disabled')
        body.evaluate('e=>e.scrollTop=0')
    page.screenshot(path=OUT/f'{prefix}-{phase}.png',animations='disabled')
def assert_mobile_result(page,selector,label,width):
    if width>560:return
    sizes=dialog(page).locator(selector).first.evaluate(r"""(e,label)=>{const r=e.getBoundingClientRect(),t=e.querySelector(label).getBoundingClientRect(),a=e.querySelector('.mm-button').getBoundingClientRect();return {row:r.width,title:t.width,titleBottom:t.bottom,actionY:a.y,actionW:a.width,actionH:a.height}}""",label)
    assert sizes['title']>=sizes['row']-60 and sizes['actionY']>=sizes['titleBottom']-0.5 and sizes['actionW']>=sizes['row']-2 and sizes['actionH']>=43.5,sizes
def clean_picker(page):
    expect(form(page).locator('input')).to_have_value('')
    expect(dialog(page).locator('.mm-catalog-results')).to_have_count(0)
    expect(dialog(page).locator('.mm-tmdb-results')).to_have_count(0)
    expect(dialog(page).locator('.mm-entry-note-draft')).to_have_count(0)
def labels(locale,name):return json.loads((ROOT/'i18n'/'locales'/locale/(name+'.json')).read_text())
try:
    for _ in range(150):
        try:urllib.request.urlopen(ORIGIN,timeout=1).close();break
        except Exception:time.sleep(.2)
    else:raise RuntimeError('Synthetic app unavailable')
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        for locale in ('pt-BR','en'):
            catalog=labels(locale,'ranking-catalog-picker');tmdb=labels(locale,'ranking-tmdb-picker')
            for theme in ('dark','light'):
                for width,height in ((320,720),(390,844),(1440,900)):
                    pre=f'{locale}-{theme}-{width}'
                    context=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,service_workers='block',reduced_motion='reduce',has_touch=width<761,is_mobile=width<761)
                    context.route('**/*',block);context.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}])
                    assert context.request.post(API+'/qa/collection-add/reset').status==204
                    assert context.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}).ok
                    page=context.new_page();page.set_default_timeout(15000);errors=[];writes=[];stage='start'
                    page.on('pageerror',lambda e:errors.append(str(e)))
                    def observe(req):
                        if req.method=='POST' and urlparse(req.url).path.endswith(('/entries/catalog','/entries/tmdb')):
                            writes.append({'path':urlparse(req.url).path,'body':req.post_data_json})
                    page.on('request',observe)
                    try:
                        go(page,HOME);grid=page.locator('.mm-poster-grid');recent=page.locator('.mm-recent-strip');expect(grid).to_be_visible();expect(recent).to_be_visible()
                        expect(grid).to_have_attribute('aria-busy','false')
                        submit=page.locator('.mm-browse-toolbar-home .mm-search-submit');expect(submit).to_be_enabled()
                        search_field=page.locator('#collection-search');search_field.fill('Sol')
                        expect(page.locator('.mm-browse-toolbar-home .mm-search-clear')).to_be_visible()
                        search_field.press('Enter');expect(page.locator('.mm-filter-chips')).to_contain_text('Sol')
                        expect(grid).to_have_attribute('aria-busy','false')
                        sorting=page.locator('.mm-browse-toolbar-home .mm-select-trigger');sorting.click();page.locator('.mm-select-option').nth(1).click()
                        genre=page.locator('.mm-browse-toolbar-home .mm-multiselect-trigger');genre.click();page.locator('.mm-multiselect-option').first.click();genre.click()
                        expected_sort=sorting.inner_text();expected_genre=genre.inner_text()
                        page.evaluate('window.__collectionProbe=document.querySelector(".mm-poster-grid")')
                        stage='clean escape and x'
                        open_header(page);clean_picker(page);shot(page,pre,'clean')
                        page.keyboard.press('Escape');closed(page);expect(page.locator('.mm-home-add')).to_be_focused()
                        open_header(page);x(page);closed(page)
                        stage='dirty browser back cancel then discard'
                        open_header(page);form(page).locator('input').fill('QA Reconciled Film')
                        page.evaluate('history.back()');expect(confirm(page)).to_be_visible();expect(confirm(page)).to_contain_text(tmdb['discardTitle'])
                        confirm(page).get_by_role('button',name=tmdb['stay']).click();opened(page);expect(form(page).locator('input')).to_have_value('QA Reconciled Film')
                        x(page);expect(confirm(page)).to_be_visible();shot(page,pre,'dirty-confirm')
                        confirm(page).get_by_role('button',name=tmdb['discard']).click();closed(page)
                        stage='confirmed catalog attach'
                        open_header(page);search(page,'QA Reconciled Film')
                        attach=dialog(page).locator('.mm-catalog-results button');expect(attach).to_be_visible()
                        expect(dialog(page).locator('.mm-entry-note-draft textarea')).to_be_visible()
                        # Provider search shares the same query; wait it settles before attach.
                        expect(attach).to_be_enabled();dialog(page).locator('.mm-entry-note-draft textarea').fill('Note synthetic catalog')
                        assert_mobile_result(page,'.mm-catalog-results li','.mm-catalog-copy',width);shot(page,pre,'catalog-results')
                        attach.click();expect(dialog(page).locator('.mm-catalog-search input')).to_be_disabled()
                        x(page);expect(dialog(page)).to_be_visible();expect(confirm(page)).to_have_count(0)
                        expect(dialog(page).get_by_text(catalog['added'],exact=True)).to_be_visible()
                        clean_picker(page);expect(recent).to_contain_text('QA Reconciled Film');assert writes[-1]['body']['entry_description']=='Note synthetic catalog'
                        assert urlparse(page.url).path==HOME and page.evaluate('window.__collectionProbe===document.querySelector(".mm-poster-grid")')
                        shot(page,pre,'confirmed-ready-next')
                        stage='confirmed unified provider import repeat'
                        search(page,'Sol');expect(dialog(page).locator('.mm-catalog-results').get_by_text('Sol',exact=True)).to_be_visible()
                        expect(dialog(page).locator('.mm-tmdb-results button')).to_have_count(1)
                        provider=dialog(page).locator('.mm-tmdb-results').get_by_role('button',name=tmdb['addNamed'].replace('{title}','Sol — uma nova aventura'));expect(provider).to_be_enabled()
                        assert_mobile_result(page,'.mm-tmdb-results li','.mm-tmdb-label',width)
                        dialog(page).locator('.mm-entry-note-draft textarea').fill('Note synthetic provider');shot(page,pre,'provider-results');provider.click()
                        expect(dialog(page).get_by_text(catalog['added'],exact=True)).to_be_visible();clean_picker(page)
                        expect(recent).to_contain_text('Sol — uma nova aventura');assert writes[-1]['body']['entry_description']=='Note synthetic provider'
                        page.keyboard.press('Escape');closed(page);expect(search_field).to_have_value('Sol');assert sorting.inner_text()==expected_sort and genre.inner_text()==expected_genre
                        stage='known rejected attach retains draft'
                        open_header(page);search(page,'QA Rejected Film');button=dialog(page).locator('.mm-catalog-results button');expect(button).to_be_enabled();button.click();expect(dialog(page).get_by_text(catalog['attachError'],exact=True)).to_be_visible()
                        page.keyboard.press('Escape');expect(confirm(page)).to_be_visible();confirm(page).get_by_role('button',name=tmdb['stay']).click();opened(page)
                        expect(form(page).locator('input')).to_have_value('QA Rejected Film');expect(dialog(page).get_by_text(catalog['attachError'],exact=True)).to_be_visible()
                        x(page);expect(confirm(page)).to_be_visible();confirm(page).get_by_role('button',name=tmdb['discard']).click();closed(page)
                        stage='uncertain attach warns and never retries automatically'
                        open_header(page);search(page,'QA Uncertain Film');button=dialog(page).locator('.mm-catalog-results button');expect(button).to_be_enabled();button.click()
                        expect(dialog(page).get_by_text(catalog['uncertain'],exact=True)).to_be_visible();page.keyboard.press('Escape');expect(confirm(page)).to_contain_text(tmdb['uncertainLeaveTitle'])
                        confirm(page).get_by_role('button',name=tmdb['stay']).click();expect(dialog(page)).to_be_visible();expect(page).to_have_url(ORIGIN+HOME+'?add=1');expect(form(page)).to_have_count(0);expect(dialog(page).get_by_role('button',name=catalog['check'])).to_be_visible();expect(dialog(page).get_by_text(catalog['uncertain'],exact=True)).to_be_visible()
                        x(page);expect(confirm(page)).to_be_visible();confirm(page).get_by_role('button',name=tmdb['leaveAnyway']).click();closed(page)
                        assert len(writes)==4,writes
                        stage='floating popup scroll preservation'
                        page.locator('.mm-clear-filters').click();expect(grid.locator('.mm-poster-card').first).to_be_visible()
                        page.locator('.mm-load-more').scroll_into_view_if_needed();page.evaluate('window.scrollTo(0,document.documentElement.scrollHeight)')
                        trigger=page.locator('.mm-fab-trigger');expect(trigger).to_be_visible();trigger.click();before=page.evaluate('scrollY');page.locator('.mm-fab-add').click();opened(page)
                        assert abs(page.evaluate('scrollY')-before)<=3
                        page.evaluate('history.back()');closed(page);page.wait_for_timeout(100);assert abs(page.evaluate('scrollY')-before)<=3
                        stage='direct query and direct route fallback'
                        go(page,HOME+'?add=1');opened(page);x(page);expect(page).to_have_url(ORIGIN+HOME);expect(dialog(page)).not_to_be_visible()
                        go(page,HOME+'/add');expect(page.locator('.mm-catalog-search')).to_be_visible();expect(dialog(page)).not_to_be_visible()
                        go(page,'/movies/collections/33333333-3333-4333-8333-333333333333');expect(page.locator('.mm-poster-grid')).to_be_visible();expect(page.locator('.mm-home-add')).to_have_count(0)
                        assert not errors,errors
                        results.append({'locale':locale,'theme':theme,'width':width,'confirmed':2,'rejected':1,'uncertain':1,'writes':len(writes),'backgroundPreserved':True,'passed':True})
                    except Exception as e:
                        page.screenshot(path=OUT/f'{pre}-failure.png');results.append({'locale':locale,'theme':theme,'width':width,'stage':stage,'passed':False,'error':str(e)});raise
                    finally:context.close()
        browser.close()
finally:
    (OUT/'report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    for process in reversed(processes):process.terminate()
    for process in processes:
        try:process.wait(timeout=10)
        except subprocess.TimeoutExpired:process.kill()
    for log in logs:log.close()
