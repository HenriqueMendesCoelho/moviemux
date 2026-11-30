"""Real Chromium for collection admission, unlisted links and public discovery.
All accounts, tokens, content, and mutations are isolated loopback fixtures."""
from __future__ import annotations
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ROOT=Path(__file__).resolve().parents[2]
OUT=ROOT/'qa-artifacts'/'membership';OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3100';API='http://127.0.0.1:3101'
RANK='11111111-1111-4111-8111-111111111111';PUBLIC='22222222-2222-4222-8222-222222222222'
HOME=f'/movies/collections/{RANK}'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3100','QA_API_PORT':'3101','QA_MOVIE_COUNT':'8','QA_MEMBERSHIP_ONLY':'true','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/'fixture.log','w'),open(OUT/'app.log','w')]
processes=[subprocess.Popen(['node','scripts/qa/collections-mock-api.ts'],cwd=ROOT,env=env,stdout=logs[0],stderr=subprocess.STDOUT),subprocess.Popen(['node','.output/server/index.mjs'],cwd=ROOT,env=env,stdout=logs[1],stderr=subprocess.STDOUT)]
results=[];errors=[];blocked=set()

def wait_server():
    for _ in range(120):
        try:
            with urllib.request.urlopen(ORIGIN,timeout=1) as r:
                if r.status==200:return
        except Exception:time.sleep(.5)
    raise RuntimeError('Fixture startup failed')
def block(route):
    parsed=urlparse(route.request.url)
    if f'{parsed.scheme}://{parsed.netloc}' in (ORIGIN,API) or parsed.scheme in ('data','blob'):
        route.continue_()
    else:
        blocked.add(f'{parsed.scheme}://{parsed.netloc}')
        route.abort()
def make_context(browser,locale,theme,width):
    context=browser.new_context(viewport={'width':width,'height':900 if width>=1440 else 844 if width>=390 else 720},color_scheme=theme,service_workers='block',reduced_motion='reduce')
    context.route('**/*',block)
    context.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}])
    context.grant_permissions(['clipboard-read','clipboard-write'],origin=ORIGIN)
    return context
def login(context,email):
    r=context.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN,'Content-Type':'application/json'},data={'email':email,'password':'fictional-test-only'})
    assert r.ok,f'fixture login {r.status}'
def goto(page,path):
    response=page.goto(ORIGIN+path,wait_until='domcontentloaded');assert response and response.ok
def capture(page,locale,theme,width,label,target):
    expect(page.locator(target).first).to_be_visible(timeout=15000)
    page.locator(target).first.scroll_into_view_if_needed()
    page.wait_for_timeout(180)
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 2'),f'horizontal overflow on {label}'
    if label == 'public-directory':
        assert page.locator('.mm-public-directory').evaluate('el => el.getBoundingClientRect().height >= innerHeight - 2')
        assert page.locator('.mm-public-directory-list li a').evaluate_all('links => links.every(el => getComputedStyle(el).whiteSpace === "nowrap" && el.scrollWidth <= el.clientWidth + 2 && el.getBoundingClientRect().height >= 44)')
    if label == 'shared-anonymous':
        assert page.locator('.mm-public-collection').evaluate('el => el.getBoundingClientRect().height >= innerHeight - 2')
    page.screenshot(path=str(OUT/f'{locale}-{theme}-{width}-{label}.png'),animations='disabled')
    results.append({'locale':locale,'theme':theme,'width':width,'capture':label,'passed':True})
def open_tab(page,label):
    page.locator('.mm-settings-tabs').get_by_role('button',name=label,exact=True).click()
def confirm(page,label):
    page.locator('dialog[open]').get_by_role('button',name=label,exact=True).click()
def string(locale,file):
    return json.loads((ROOT/'i18n'/'locales'/locale/(file+'.json')).read_text())
def click(page,label,scope=None):
    (scope or page).get_by_role('button',name=label,exact=True).click()

try:
    wait_server()
    with sync_playwright() as p:
        browser=p.chromium.launch()
        for locale in ('pt-BR','en'):
            detail=string(locale,'ranking-detail');visibility=string(locale,'ranking-visibility');ranking=string(locale,'rankings');public=string(locale,'public-collection');join=string(locale,'ranking-join');invite=string(locale,'ranking-invitation-issuer')
            for theme in ('dark','light'):
                for width in (320,390,1440):
                    print(f'Membership QA {locale}/{theme}/{width}',flush=True)
                    owner=make_context(browser,locale,theme,width);visitor=make_context(browser,locale,theme,width)
                    own=owner.new_page();guest=visitor.new_page()
                    for page in (own,guest):
                        page.set_default_timeout(15000)
                        page.on('pageerror',lambda e: errors.append(str(e)))
                        page.on('console',lambda m: errors.append(m.text) if m.type=='error' and 'Failed to load resource' not in m.text else None)
                    try:
                        assert owner.request.post(API+'/__qa/membership/reset').status==204
                        login(owner,'demo@moviemux.test')
                        goto(own,HOME+'/settings')
                        expect(own.locator('.mm-visibility-settings')).to_be_visible()
                        open_tab(own,detail['tab_admission'])
                        expect(own.locator('.mm-admission-requests')).to_contain_text('Alex')
                        capture(own,locale,theme,width,'admission-owner','.mm-admission-settings')
                        click(own,ranking['admission']['OPEN'],own.locator('.mm-admission-danger'))
                        capture(own,locale,theme,width,'admission-confirm','dialog[open]')
                        confirm(own,detail['admissionChangeConfirm'])
                        expect(own.locator('.mm-admission-requests')).to_contain_text(detail['admissionPaused'])
                        capture(own,locale,theme,width,'admission-paused','.mm-admission-settings')
                        click(own,ranking['admission']['APPROVAL'],own.locator('.mm-admission-danger'))
                        confirm(own,detail['admissionChangeConfirm'])
                        expect(own.locator('.mm-admission-requests').get_by_role('button',name=detail['admissionApproveConfirm'],exact=True)).to_be_enabled()
                        open_tab(own,detail['tab_general'])
                        click(own,visibility['makeUnlisted'],own.locator('.mm-visibility-settings'))
                        confirm(own,visibility['confirmSave'])
                        expect(own.locator('.mm-unlisted-share')).to_be_visible()
                        capture(own,locale,theme,width,'owner-share','.mm-unlisted-share')
                        click(own,visibility['copyShare'],own.locator('.mm-unlisted-share'))
                        expect(own.locator('.mm-unlisted-share')).to_contain_text(visibility['shareCopied'])
                        old=own.evaluate('navigator.clipboard.readText()')
                        assert old.startswith(ORIGIN+'/movies/collections/shared#') and len(old.rsplit('#',1)[1])==43
                        click(own,visibility['rotate'],own.locator('.mm-unlisted-share'))
                        capture(own,locale,theme,width,'share-rotate-confirm','dialog[open]')
                        confirm(own,visibility['rotate'])
                        expect(own.locator('.mm-unlisted-share')).to_contain_text(visibility['shareRotated'])
                        click(own,visibility['copyShare'],own.locator('.mm-unlisted-share'))
                        expect(own.locator('.mm-unlisted-share')).to_contain_text(visibility['shareCopied'])
                        new=own.evaluate('navigator.clipboard.readText()');assert old!=new
                        assert old.rsplit('#',1)[1] not in own.content() and new.rsplit('#',1)[1] not in own.content()
                        open_tab(own,detail['tab_admission'])
                        click(own,ranking['admission']['INVITATION'],own.locator('.mm-admission-danger'))
                        confirm(own,detail['admissionChangeConfirm'])
                        expect(own.locator('.mm-admission-requests')).to_contain_text(detail['admissionPaused'])
                        open_tab(own,detail['tab_members'])
                        expect(own.locator('.mm-email-invite')).to_be_visible(timeout=15000)
                        own.locator('.mm-email-invite').click()
                        own.locator('.mm-issuer-form input[type=email]').fill('candidate@ssr.test')
                        capture(own,locale,theme,width,'email-invite','.mm-issuer-form')
                        own.locator('.mm-issuer-form button[type=submit]').click()
                        expect(own.get_by_text(invite['emailAccepted'])).to_be_visible()
                        open_tab(own,detail['tab_admission'])
                        click(own,ranking['admission']['APPROVAL'],own.locator('.mm-admission-danger'))
                        confirm(own,detail['admissionChangeConfirm'])
                        expect(own.locator('.mm-admission-requests').get_by_role('button',name=detail['admissionApproveConfirm'],exact=True)).to_be_enabled()
                        goto(guest,'/public/movies/collections')
                        expect(guest.locator('.mm-public-directory-list')).to_contain_text('Clube de filmes')
                        expect(guest.locator('.mm-public-directory-list')).not_to_contain_text('Cinema da galera')
                        capture(guest,locale,theme,width,'public-directory','.mm-public-directory')
                        guest.locator('#public-directory-search').fill('does-not-exist');click(guest,public['searchAction'])
                        expect(guest.get_by_text(public['discoverEmpty'])).to_be_visible()
                        guest.locator('#public-directory-search').fill('Clube');click(guest,public['searchAction'])
                        expect(guest.locator('.mm-public-directory-list')).to_contain_text('Clube de filmes')
                        goto(guest,old.removeprefix(ORIGIN))
                        expect(guest.locator('.mm-public-collection-feedback')).to_contain_text(public['unavailable'])
                        goto(guest,f'/public/movies/collections/{RANK}')
                        expect(guest.locator('.mm-public-collection-feedback')).to_contain_text(public['unavailable'])
                        goto(guest,new.removeprefix(ORIGIN))
                        expect(guest.locator('.mm-public-collection-list')).to_contain_text('Além do horizonte')
                        assert new.rsplit('#',1)[1] not in guest.content()
                        capture(guest,locale,theme,width,'shared-anonymous','.mm-public-collection')
                        login(visitor,'visitor@ssr.test')
                        click(guest,join['checkSession'])
                        expect(guest.get_by_role('button',name=join['requestAccess'],exact=True)).to_be_visible()
                        click(guest,join['requestAccess'])
                        expect(guest.get_by_text(join['pending'],exact=True)).to_be_visible()
                        capture(guest,locale,theme,width,'shared-pending','.mm-join-ranking')
                        goto(own,HOME+'/settings')
                        open_tab(own,detail['tab_admission'])
                        row=own.locator('.mm-admission-requests li').filter(has_text='Visitante')
                        expect(row).to_be_visible()
                        click(own,detail['admissionApproveConfirm'],row)
                        confirm(own,detail['admissionApproveConfirm'])
                        expect(row).not_to_be_visible()
                        click(guest,join['check'])
                        expect(guest.get_by_role('link',name=join['open'],exact=True)).to_be_visible()
                        capture(guest,locale,theme,width,'shared-approved','.mm-join-ranking')
                        goto(guest,f'/movies/collections/{PUBLIC}/join')
                        expect(guest.get_by_role('button',name=join['join'],exact=True)).to_be_visible()
                        click(guest,join['join'])
                        expect(guest.get_by_role('link',name=join['open'],exact=True)).to_be_visible()
                        capture(guest,locale,theme,width,'public-open-joined','.mm-join-ranking')
                        results.append({'locale':locale,'theme':theme,'width':width,'flow':'admission-share-discovery','passed':True})
                    except Exception as e:
                        results.append({'locale':locale,'theme':theme,'width':width,'error':str(e)[:1000]})
                        own.screenshot(path=str(OUT/f'{locale}-{theme}-{width}-owner-failure.png'),animations='disabled')
                        guest.screenshot(path=str(OUT/f'{locale}-{theme}-{width}-visitor-failure.png'),animations='disabled')
                    finally:
                        owner.close();visitor.close()
        browser.close()
finally:
    for process in processes:
        process.terminate()
    for process in processes:
        try:process.wait(timeout=5)
        except subprocess.TimeoutExpired:process.kill()
    for log in logs: log.close()
    (OUT/'report.json').write_text(json.dumps({'results':results,'errors':errors,'blocked_origins':sorted(blocked)},indent=2))
assert not errors and all(x.get('passed') for x in results),f'Membership QA failed: see report ({len(errors)} console/page errors)'
