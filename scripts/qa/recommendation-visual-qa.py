"""Actual Chromium recommendation compose/inbox/reply through isolated Nuxt, fictional users only."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'qa-artifacts'/'recommendations'; OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3180'; API='http://127.0.0.1:3181'; SOCKET='http://127.0.0.1:3182'
RANK='11111111-1111-4111-8111-111111111111'; FILM=f'/movies/collections/{RANK}/films/00000000-0000-4000-8000-000000000100'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3180','QA_API_PORT':'3181','QA_MOVIE_COUNT':'14','QA_RECOMMENDATIONS':'true','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':SOCKET,'NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
# Exercise the actual default, not just an explicit false override.
env.pop('NUXT_PUBLIC_TV_ENABLED',None)
logs=[open(OUT/f'{x}.log','w') for x in ('api','socket','app')]
processes=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','scripts/qa/realtime-socket-fixture.mjs','.output/server/index.mjs'),logs)]
results=[]; errors=[]; failed_http=[]; stage='startup'
def wait_ready():
    for _ in range(150):
        try:
            urllib.request.urlopen(ORIGIN,timeout=1).close()
            return
        except Exception: time.sleep(.2)
    raise RuntimeError('Synthetic app failed to start')
def block(route):
    u=urlparse(route.request.url)
    if f'{u.scheme}://{u.netloc}' in (ORIGIN, API, SOCKET, 'ws://127.0.0.1:3180') or u.scheme in ('blob','about','data'):
        route.continue_()
    elif u.hostname=='fonts.googleapis.com':
        route.fulfill(status=200,content_type='text/css',body='')
    else: route.abort()
def hydrate(page):
    page.wait_for_function("""() => {const app=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(app)&&app.config.globalProperties?.$nuxt?.isHydrating!==true}""")
def shot(page,locale,theme,width,name,locator):
    expect(locator).to_be_visible(); locator.scroll_into_view_if_needed(); page.wait_for_timeout(150)
    expect(page.locator('html')).to_have_attribute('data-theme',theme)
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+2'),name
    assert locator.evaluate('el=>el.scrollWidth<=el.clientWidth+2'),name
    page.screenshot(path=OUT/f'{locale}-{theme}-{width}-{name}.png',full_page=True,animations='disabled')
    results.append({'locale':locale,'theme':theme,'width':width,'surface':name,'passed':True})
try:
    wait_ready()
    with sync_playwright() as pw:
        browser=pw.chromium.launch()
        for locale in ('pt-BR','en'):
            labels=json.loads((ROOT/'i18n'/'locales'/locale/'recommendations.json').read_text())
            for theme in ('dark','light'):
                for width,height in ((320,720),(390,844),(1440,900)):
                    ctx=browser.new_context(viewport={'width':width,'height':height},color_scheme=theme,service_workers='block')
                    ctx.route('**/*',block)
                    ctx.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}])
                    assert ctx.request.post(API+'/qa/recommendations/reset').status==204
                    login=ctx.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN,'Content-Type':'application/json'},data={'email':'demo@moviemux.test','password':'fictional-test-only'}); assert login.ok
                    page=ctx.new_page();page.set_default_timeout(15000)
                    page.on('pageerror',lambda e:errors.append(str(e)))
                    tv_browser_requests=[]
                    page.on('request',lambda r:tv_browser_requests.append(urlparse(r.url).path) if urlparse(r.url).path.startswith('/api/tv/') else None)
                    def observe(response):
                        u=urlparse(response.url)
                        if f'{u.scheme}://{u.netloc}'==ORIGIN and u.path.startswith('/api/recommendations') and response.status>=400:
                            failed_http.append({'path':u.path,'status':response.status})
                    page.on('response',observe)
                    stage='inbox'
                    page.goto(ORIGIN+'/recommendations',wait_until='domcontentloaded');hydrate(page)
                    inbox=page.locator('.mm-recommendation-inbox'); expect(inbox).to_be_visible()
                    expect(page.locator('a[href^="/tv"]')).to_have_count(0)
                    if locale=='pt-BR' and theme=='dark' and width==320:
                        stage='tv-disabled-direct'
                        for path in ('/tv/collections','/tv/collections/'+RANK,'/tv/collections/'+RANK+'/00000000-0000-4000-8000-000000000100','/api/tv/collections','/api/tv/catalog/search?query=QA'):
                            denied=ctx.request.get(ORIGIN+path,max_redirects=0);assert denied.status==404,(path,denied.status)
                        denied=ctx.request.post(ORIGIN+'/api/recommendations',headers={'Origin':ORIGIN,'Content-Type':'application/json','X-CSRF-Token':login.json()['csrfToken']},data={'recipient_id':'73000000-0000-4000-8000-000000000002','media_type':'TV','tmdb_id':123,'title':'Series QA','poster_path':None,'message':None})
                        assert denied.status==503 and denied.json().get('data',{}).get('code')=='recommendation.tv_disabled',denied.status
                    stage='inbox'
                    card=inbox.locator('.mm-recommendation-card');expect(card).to_have_count(1)
                    expect(card).to_contain_text('Marina QA');expect(card).to_contain_text('Entre estrelas')
                    expect(card.locator('.mm-identity-badge-art')).to_have_count(2)
                    expect(card.locator('.mm-recommendation-unread-chip')).to_be_visible()
                    expect(page.locator('.mm-recommendation-nav-count, .mm-mobile-recommendations > span').filter(visible=True).first).to_have_text('1')
                    shot(page,locale,theme,width,'inbox-unread',inbox)
                    card.locator('.mm-recommendation-toggle').click()
                    stage='details-watchlist'
                    card.get_by_role('button',name=labels['details'],exact=True).click()
                    summary=page.locator('dialog.mm-summary-dialog');expect(summary).to_be_visible()
                    expect(summary.locator('h2').filter(has_text='Entre estrelas')).to_be_visible()
                    shot(page,locale,theme,width,'movie-details',summary)
                    page.keyboard.press('Escape');expect(summary).not_to_be_visible()
                    card.get_by_role('button',name=labels['addWatchlist'],exact=True).click()
                    wl=page.locator('dialog[open]').filter(has=page.locator('.mm-watchlist-menu'));expect(wl).to_be_visible()
                    shot(page,locale,theme,width,'watchlist-choice',wl)
                    with page.expect_response(lambda r:'/api/user/wishlist/' in r.url and r.request.method=='PATCH') as added:
                        wl.locator('.mm-watchlist-menu button').first.click()
                    assert added.value.status==200
                    expect(wl.get_by_text(labels['addedWatchlist'],exact=True)).to_be_visible()
                    page.keyboard.press('Escape');expect(wl).not_to_be_visible()
                    stage='read'
                    with page.expect_response(lambda r:r.url.endswith('/read') and r.request.method=='POST') as read:
                        card.locator('.mm-recommendation-mark-read').click()
                    assert read.value.status==204
                    expect(card.locator('.mm-recommendation-unread-chip')).not_to_be_visible()
                    expect(page.locator('.mm-recommendation-nav-count, .mm-mobile-recommendations > span').filter(visible=True)).to_have_count(0)
                    stage='reply'
                    card.locator('.mm-recommendation-reply-button').click()
                    form=card.locator('.mm-recommendation-reply')
                    expect(form).to_be_visible();form.locator('textarea').fill('Obrigada pela indicação!')
                    shot(page,locale,theme,width,'reply',form)
                    with page.expect_response(lambda r:r.url.endswith('/respond') and r.request.method=='POST') as reply:
                        form.locator('button[type=submit]').click()
                    assert reply.value.status==200
                    expect(card.locator('.mm-recommendation-response')).to_contain_text('Obrigada pela indicação!')
                    page.reload(wait_until='domcontentloaded');hydrate(page)
                    page.locator('.mm-recommendation-toggle').click()
                    expect(page.locator('.mm-recommendation-response')).to_contain_text('Obrigada pela indicação!')
                    shot(page,locale,theme,width,'reply-persisted',page.locator('.mm-recommendation-inbox'))
                    stage='compose-film'
                    page.goto(ORIGIN+FILM,wait_until='domcontentloaded');hydrate(page)
                    button=page.locator('.mm-recommend-media');expect(button).to_be_visible();button.click()
                    dialog=page.get_by_role('dialog',name=labels['title'],exact=True)
                    form=dialog.locator(':scope > .mm-modal-content > .mm-recommend-form');expect(form).to_be_visible()
                    expect(form.get_by_text('Marina QA',exact=False)).to_be_visible()
                    form.locator('input[type=radio]').check();form.locator('textarea').fill('Este filme é excelente.')
                    shot(page,locale,theme,width,'compose-film',dialog)
                    with page.expect_response(lambda r:r.url.endswith('/api/recommendations') and r.request.method=='POST') as send:
                        form.locator('button[type=submit]').click()
                    assert send.value.status==201
                    posted=send.value.request.post_data_json
                    assert posted['media_type']=='MOVIE' and posted['tmdb_id']==100 and posted['message']=='Este filme é excelente.' and set(posted)=={'recipient_id','media_type','tmdb_id','title','poster_path','message'}
                    expect(form).not_to_be_visible()
                    stage='outbox'
                    page.goto(ORIGIN+'/recommendations?direction=OUTGOING',wait_until='domcontentloaded');hydrate(page)
                    card=page.locator('.mm-recommendation-card');expect(card).to_contain_text('Este filme é excelente.')
                    expect(card.locator('.mm-recommendation-reply-button')).to_have_count(0)
                    shot(page,locale,theme,width,'outbox',page.locator('.mm-recommendation-inbox'))
                    stage='discover-compose'
                    page.goto(ORIGIN+'/movie/discover?movie=100',wait_until='domcontentloaded');hydrate(page)
                    button=page.locator('dialog.mm-summary-dialog .mm-recommend-media')
                    expect(button).to_be_visible();button.click()
                    dialog=page.get_by_role('dialog',name=labels['title'],exact=True)
                    expect(dialog).to_be_visible();expect(dialog.locator(':scope > .mm-modal-content > .mm-recommend-form')).to_be_visible()
                    expect(page.locator('dialog.mm-summary-dialog')).to_be_visible();expect(dialog.get_by_text('Marina QA',exact=False)).to_be_visible()
                    shot(page,locale,theme,width,'compose-discover',dialog)
                    page.keyboard.press('Escape');expect(dialog).not_to_be_visible();expect(page.locator('dialog.mm-summary-dialog')).to_be_visible();expect(button).to_be_focused()
                    stage='tv-disabled-history'
                    assert ctx.request.post(API+'/qa/recommendations/seed-tv-history').status==204
                    page.goto(ORIGIN+'/recommendations',wait_until='domcontentloaded');hydrate(page)
                    historical=page.locator('.mm-recommendation-card');expect(historical).to_have_count(1)
                    expect(historical).to_contain_text('Série de arquivo QA')
                    historical.locator('.mm-recommendation-toggle').click()
                    expect(historical.locator('a[href="https://www.themoviedb.org/tv/123"]')).to_be_visible()
                    expect(historical.locator('.mm-recommendation-media-actions button')).to_have_count(0)
                    with page.expect_response(lambda r:r.url.endswith('/read') and r.request.method=='POST') as read:
                        historical.locator('.mm-recommendation-mark-read').click()
                    assert read.value.status==204
                    historical.locator('.mm-recommendation-reply-button').click()
                    form=historical.locator('.mm-recommendation-reply');form.locator('textarea').fill('Histórico preservado.')
                    with page.expect_response(lambda r:r.url.endswith('/respond') and r.request.method=='POST') as reply:
                        form.locator('button[type=submit]').click()
                    assert reply.value.status==200
                    expect(historical.locator('.mm-recommendation-response')).to_contain_text('Histórico preservado.')
                    shot(page,locale,theme,width,'tv-disabled-history',page.locator('.mm-recommendation-inbox'))
                    assert not tv_browser_requests,tv_browser_requests
                    assert ctx.request.get(API+'/qa/recommendations/tv-metrics').json()=={'tvRequests':0,'tvSends':0}
                    ctx.close()
        browser.close()
    assert not errors,errors
    assert not failed_http,failed_http
except Exception as error:
    results.append({'stage':stage,'error':str(error),'passed':False})
    if 'page' in locals():
        try:page.screenshot(path=OUT/'failure.png',full_page=True,animations='disabled')
        except Exception:pass
    raise
finally:
    (OUT/'report.json').write_text(json.dumps({'results':results,'page_errors':errors,'http_failures':failed_http},ensure_ascii=False,indent=2))
    for p in processes:p.terminate()
    for p in processes:
        try:p.wait(timeout=10)
        except subprocess.TimeoutExpired:p.kill()
    for log in logs:log.close()
