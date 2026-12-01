"""Real Chromium for compact earned account identity badges; synthetic loopback only."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[2]; OUT=ROOT/'qa-artifacts'/'identity-badges'; OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3100'; API='http://127.0.0.1:3101'; SOCKET='http://127.0.0.1:3102'
RANK='11111111-1111-4111-8111-111111111111'; HOME=f'/movies/collections/{RANK}'; FILM=HOME+'/films/00000000-0000-4000-8000-000000000100'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3100','QA_API_PORT':'3101','QA_MOVIE_COUNT':'14','QA_CAST_ONLY':'true','QA_MEMBERSHIP_ONLY':'true','QA_IDENTITY_BADGES':'true','QA_PROGRESSION_LEVEL':'93','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':SOCKET,'NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{x}.log','w') for x in ('api','socket','app')]
processes=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','scripts/qa/realtime-socket-fixture.mjs','.output/server/index.mjs'),logs)]
results=[]; errors=[]; http_failures=[]; stage="startup"
def wait_ready():
    for _ in range(150):
        try:
            with urllib.request.urlopen(SOCKET+'/qa/state',timeout=1) as r: assert r.status==200
            with urllib.request.urlopen(ORIGIN,timeout=1) as r:
                if r.status==200: return
        except Exception:time.sleep(.2)
    raise RuntimeError('Synthetic services not ready')
def block(route):
    u=urlparse(route.request.url)
    if f'{u.scheme}://{u.netloc}' in (ORIGIN, API, SOCKET, 'ws://127.0.0.1:3100') or u.scheme in ('blob','about','data'):
        route.continue_()
    elif u.hostname=='fonts.googleapis.com':
        route.fulfill(status=200,content_type='text/css',body='')
    else: route.abort()
def badges(locator,count):
    expect(locator.locator('.mm-identity-badge-art')).to_have_count(count,timeout=10000)
    for badge in locator.locator('.mm-identity-badge-art').all():
        expect(badge).to_be_visible(); expect(badge.locator('svg')).to_be_visible()
        assert len(badge.get_attribute('aria-label') or '') > 2
        assert badge.evaluate('el=>el.offsetWidth<=32 && el.offsetHeight<=36 && el.offsetWidth>=16')
def shot(page,locale,theme,width,name,locator):
    expect(locator).to_be_visible(); locator.scroll_into_view_if_needed(); page.wait_for_timeout(200)
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+2'),name
    locator.screenshot(path=OUT/f'{locale}-{theme}-{width}-{name}.png',animations='disabled')
    results.append({'locale':locale,'theme':theme,'width':width,'surface':name,'passed':True})
try:
    wait_ready()
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        for locale in ('pt-BR','en'):
            labels=json.loads((ROOT/'i18n'/'locales'/locale/'ranking-own-rating.json').read_text())
            detail=json.loads((ROOT/'i18n'/'locales'/locale/'ranking-detail.json').read_text())
            account=json.loads((ROOT/'i18n'/'locales'/locale/'account.json').read_text())
            for theme in ('dark','light'):
                for width,height in ((390,844),(1440,900)):
                    context=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,service_workers='block',reduced_motion='reduce',has_touch=width==390)
                    context.route('**/*',block)
                    context.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}])
                    login=context.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN,'Content-Type':'application/json'},data={'email':'demo@moviemux.test','password':'fictional-test-only'}); assert login.ok
                    page=context.new_page(); page.set_default_timeout(12000)
                    page.on('pageerror',lambda e:errors.append(str(e)))
                    def observe(response):
                        u=urlparse(response.url)
                        if f'{u.scheme}://{u.netloc}'==ORIGIN and response.status>=400:
                            http_failures.append({'path':u.path,'method':response.request.method,'status':response.status})
                    page.on('response',observe)
                    stage='film-revealed'
                    page.goto(ORIGIN+FILM,wait_until='domcontentloaded')
                    table=page.locator('.mm-rating-table');expect(table).to_be_visible()
                    badges(table.locator('tr').filter(has_text='Marina'),2)
                    badges(table.locator('tr').filter(has_text='Alex'),2)
                    badges(table.locator('tr').filter(has_text='Rafa'),0)
                    shot(page,locale,theme,width,'film-revealed-reviews',table)
                    stage='film-earned-badge-tooltip'
                    legacy=json.loads((ROOT/'i18n'/'locales'/locale/'progression.json').read_text())
                    medal=table.locator('tr').filter(has_text='Marina').locator('.mm-identity-badge-art').filter(has=page.locator('svg')).last
                    expect(medal).to_have_attribute('aria-label',legacy['legacy'])
                    expect(medal).to_have_attribute('tabindex','0')
                    assert medal.get_attribute('title') is None
                    medal.scroll_into_view_if_needed()
                    page.wait_for_function("""() => {const app=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(app)&&app.config.globalProperties?.$nuxt?.isHydrating!==true}""")
                    before=table.bounding_box()
                    tooltip=page.locator('.mm-tooltip-portal[role=tooltip]')
                    if width==390:
                        medal.tap()
                    else:
                        medal.hover()
                    expect(tooltip).to_be_visible();expect(tooltip).to_have_text(legacy['legacyDescription'])
                    expect(medal).to_have_attribute('aria-describedby',tooltip.get_attribute('id'))
                    rect=tooltip.bounding_box();assert rect and rect['x']>=7 and rect['y']>=7 and rect['x']+rect['width']<=width-7 and rect['y']+rect['height']<=height-7,rect
                    style=tooltip.evaluate("e=>({bg:getComputedStyle(e).backgroundColor,blur:getComputedStyle(e).backdropFilter,position:getComputedStyle(e).position})")
                    assert style['position']=='fixed' and 'blur(' in style['blur'],style
                    after=table.bounding_box();assert before and after and abs(before['width']-after['width'])<=1 and abs(before['height']-after['height'])<=1,(before,after)
                    tooltip.screenshot(path=OUT/f'{locale}-{theme}-{width}-legacy-tooltip.png',animations='disabled')
                    if width==390:
                        medal.tap();expect(tooltip).to_have_count(0)
                        medal.tap();expect(tooltip).to_be_visible()
                        page.touchscreen.tap(5,5);expect(tooltip).to_have_count(0)
                    else:
                        tooltip.hover();expect(tooltip).to_be_visible()
                        page.keyboard.press('Escape');expect(tooltip).to_have_count(0)
                        page.mouse.move(5,5)
                    medal.focus();page.keyboard.press('Enter') if width==390 else None
                    expect(tooltip).to_be_visible()
                    page.keyboard.press('Escape');expect(tooltip).to_have_count(0)
                    assert medal.get_attribute('aria-describedby') is None
                    results.append({'locale':locale,'theme':theme,'width':width,'surface':'film-earned-badge-tooltip','passed':True,'style':style,'bounds':rect})
                    author=page.locator('.mm-movie-content p').filter(has_text='Alex').filter(has=page.locator('.mm-identity-badges')).first
                    badges(author,2);shot(page,locale,theme,width,'film-added-by',author)
                    page.get_by_role('button',name=labels['edit'],exact=True).click()
                    form=page.locator('.mm-own-form');badges(form,2)
                    expect(form.locator('.mm-self-identity-name')).to_contain_text('Conta de demonstração')
                    shot(page,locale,theme,width,'film-own-rating',form)
                    page.keyboard.press('Escape');expect(form).not_to_be_visible()
                    hidden=HOME+'/films/00000000-0000-4000-8000-000000000101'
                    page.goto(ORIGIN+hidden,wait_until='domcontentloaded');expect(page.locator('.mm-manual-reveal')).to_be_visible()
                    expect(page.locator('.mm-rating-table')).to_have_count(0)
                    expect(page.locator('.mm-review-identity .mm-identity-badges')).to_have_count(0)
                    page.get_by_role('button',name=labels['edit'],exact=True).click()
                    form=page.locator('.mm-own-form');badges(form,2);shot(page,locale,theme,width,'film-hidden-own-rating',form)
                    page.keyboard.press('Escape')
                    page.goto(ORIGIN+HOME+'/settings',wait_until='domcontentloaded')
                    expect(page.locator('#collection-name')).to_be_visible()
                    page.locator('[aria-controls=collection-settings-members]').click()
                    roster=page.locator('.mm-member-roster');expect(roster).to_be_visible();roster.locator('button[aria-expanded]').click()
                    member=roster.locator('li').filter(has_text='Marina');badges(member,2);shot(page,locale,theme,width,'collection-member',member)
                    page.locator('[aria-controls=collection-settings-admission]').click()
                    pending=page.locator('.mm-admission-requests li').filter(has_text='Alex');badges(pending,2);shot(page,locale,theme,width,'admission-pending',pending)
                    stage='admin-hydration'
                    response=page.goto(ORIGIN+'/adm',wait_until='domcontentloaded');assert response and response.ok
                    page.wait_for_function("""() => {const app=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(app)&&app.config.globalProperties?.$nuxt?.isHydrating!==true}""")
                    tab=page.get_by_role('button',name=account['allUsers'],exact=True);expect(tab).to_be_visible();tab.click();expect(tab).to_have_attribute('aria-pressed','true')
                    users=page.locator('table.mm-data-table');expect(users).to_be_visible()
                    peer_row=users.locator('tr').filter(has_text='Outro cinéfilo');expect(peer_row).to_be_visible();badges(peer_row,1)
                    shot(page,locale,theme,width,'admin-users',users)
                    stage='self-watchlist-owner'
                    page.goto(ORIGIN+'/movie/watchlist/list-1',wait_until='domcontentloaded')
                    info=page.locator('.mm-list-info');expect(info).to_be_visible();info.locator('summary').click();badges(info.locator('dd').first,2)
                    shot(page,locale,theme,width,'self-watchlist-owner',info.locator('dl'))
                    context.close()
        browser.close()
    assert not errors,errors
except Exception as error:
    results.append({'stage':stage,'error':str(error),'passed':False})
    if 'page' in locals():
        try:page.screenshot(path=OUT/'failure.png',full_page=True,animations='disabled')
        except Exception:pass
    raise
finally:
    (OUT/'report.json').write_text(json.dumps({'results':results,'page_errors':errors,'http_failures':http_failures},ensure_ascii=False,indent=2))
    for process in processes:process.terminate()
    for process in processes:
        try:process.wait(timeout=10)
        except subprocess.TimeoutExpired:process.kill()
    for log in logs:log.close()
