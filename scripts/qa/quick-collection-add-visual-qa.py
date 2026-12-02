"""Real Chromium direct collection add, fictional loopback only (no external I/O)."""
import json, os, secrets, subprocess, time, urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[2];OUT=ROOT/'qa-artifacts'/'quick-collection-add';OUT.mkdir(parents=True,exist_ok=True)
ORIGIN='http://127.0.0.1:3300';API='http://127.0.0.1:3301'
env={**os.environ,'HOST':'127.0.0.1','PORT':'3300','QA_API_PORT':'3301','QA_MOVIE_COUNT':'14','QA_QUICK_COLLECTION_ADD':'true','QA_PROGRESSION_LEVEL':'1','NUXT_API_UPSTREAM':API,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':ORIGIN,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_TMDB_IMAGE_BASE':API+'/t/p','NUXT_PUBLIC_RANKING_TMDB_PICKER_ENABLED':'true','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
logs=[open(OUT/f'{name}.log','w') for name in ('api','app')]
processes=[subprocess.Popen(['node',file],cwd=ROOT,env=env,stdout=log,stderr=subprocess.STDOUT) for file,log in zip(('scripts/qa/collections-mock-api.ts','.output/server/index.mjs'),logs)]
results=[]
def block(route):
    u=urlparse(route.request.url)
    if f'{u.scheme}://{u.netloc}' in (ORIGIN,API,'ws://127.0.0.1:3300') or u.scheme in ('blob','about','data'):route.continue_()
    elif u.hostname=='fonts.googleapis.com':route.fulfill(status=200,content_type='text/css',body='')
    else:route.abort()
def hydrate(page):
    page.wait_for_function("""() => {const app=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(app)&&app.config.globalProperties?.$nuxt?.isHydrating!==true}""")
def modal(page,expected=3):
    d=page.locator('dialog[open].mm-quick-collection-add');expect(d).to_be_visible()
    expect(d.locator('.mm-quick-destination')).to_have_count(expected)
    expect(d.get_by_text('QA Arquivada',exact=True)).to_have_count(0);expect(d.get_by_text('QA Somente leitura',exact=True)).to_have_count(0)
    expect(d.locator('.mm-quick-poster img')).to_be_visible()
    return d
def geometry(d):
    return d.evaluate("""el=>{
      const list=el.querySelector('.mm-quick-destinations'), body=el.querySelector('.mm-quick-body'),
            selected=list?.querySelector('.mm-quick-destination.selected'), header=el.querySelector('.mm-modal-header'),
            footer=el.querySelector('.mm-quick-form-actions');
      const rect=n=>n?.getBoundingClientRect();
      const inside=(r,c)=>!!r&&!!c&&r.top>=c.top-1&&r.bottom<=c.bottom+1&&r.left>=c.left-1&&r.right<=c.right+1;
      const clip=n=>{const r=rect(n);return {top:r.top+n.clientTop,bottom:r.top+n.clientTop+n.clientHeight,left:r.left+n.clientLeft,right:r.left+n.clientLeft+n.clientWidth}};
      const rows=list?Array.from(list.querySelectorAll('.mm-quick-destination')):[];
      const textRects=row=>{const range=document.createRange();range.selectNodeContents(row.querySelector('span'));return Array.from(range.getClientRects());};
      const textInsideRows=rows.every(row=>textRects(row).every(r=>inside(r,clip(row)))&&Array.from(row.querySelectorAll('input,svg')).every(n=>inside(rect(n),clip(row))));
      const rowsSeparated=rows.every((row,i)=>i===0||rect(rows[i-1]).bottom<=rect(row).top+1);
      return {header:inside(rect(header),rect(el)),footer:!footer||inside(rect(footer),rect(el)),
        textInsideRows,rowsSeparated,selectedLines:selected?textRects(selected).length:0,selectedHeight:selected?rect(selected).height:0,
        bodyNoOverflow:body.scrollWidth<=body.clientWidth+2,
        listNoHorizontal:!list||list.scrollWidth<=list.clientWidth+2,
        listScroll:list?.scrollTop??0,listOverflow:!!list&&list.scrollHeight>list.clientHeight+1,
        allRowsVisible:!!list&&Array.from(list.querySelectorAll('.mm-quick-destination')).every(row=>inside(rect(row),clip(list))),
        selectedInList:!!selected&&inside(rect(selected),clip(list)),
        selectedInBody:!!selected&&inside(rect(selected),clip(body)),
        selectedFocused:!!selected?.contains(document.activeElement),
        selectedText:selected?.innerText??''};
    }""")
def assert_selection(d,short=False):
    expect(d.locator('.mm-quick-destination.selected')).to_have_count(1)
    for _ in range(40):
        g=geometry(d)
        if g['selectedInList'] and g['selectedInBody']:break
        time.sleep(.05)
    assert g['selectedInList'] and g['selectedInBody'],g
    assert g['header'] and g['footer'] and g['bodyNoOverflow'] and g['listNoHorizontal'] and g['textInsideRows'] and g['rowsSeparated'],g
    if short:assert g['allRowsVisible'] and not g['listOverflow'],g
    return g
def choose(d,title):
    d.locator('.mm-quick-destination').filter(has_text=title).locator('input').check()
    assert_selection(d,short=d.locator('.mm-quick-destination').count()<=3)
def open_card(page,selector,labels,expected=3):
    card=page.locator(selector).first;expect(card).to_be_visible()
    card.locator('.mm-context-trigger').click()
    action=page.locator('[role=menu]').get_by_role('menuitem',name=labels['title'],exact=True)
    expect(action).to_be_visible();action.click()
    return modal(page,expected)
def shot(page,d,prefix,name,width,height):
    rect=d.bounding_box();assert rect and rect['x']>=0 and rect['y']>=0 and rect['x']+rect['width']<=width+1 and rect['y']+rect['height']<=height+1,rect
    assert d.evaluate('el=>el.scrollWidth<=el.clientWidth+2')
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+2')
    g=geometry(d);assert g['header'] and g['footer'] and g['bodyNoOverflow'] and g['listNoHorizontal'] and g['textInsideRows'] and g['rowsSeparated'],g
    for btn in d.locator('.mm-quick-actions .mm-button,.mm-quick-scores button').all():
        size=btn.evaluate("e=>({text:e.innerText,height:e.getBoundingClientRect().height,scroll:e.scrollWidth,client:e.clientWidth})")
        assert size['height']>=43 and size['scroll']<=size['client']+2,size
    actions=d.locator('.mm-quick-form-actions')
    if actions.count():
        add=actions.locator('button[type=submit]');cancel=actions.locator('.mm-quick-cancel')
        expect(add).to_be_enabled();expect(cancel).to_be_enabled()
        actual=actions.evaluate("""el=>{
          const [a,c]=el.querySelectorAll('button'), x=a.getBoundingClientRect(), y=c.getBoundingClientRect();
          return {add:getComputedStyle(a).backgroundColor,cancel:getComputedStyle(c).backgroundColor,
                  addColor:getComputedStyle(a).color,cancelColor:getComputedStyle(c).color,
                  row:Math.abs(x.y-y.y)<1,icons:!!a.querySelector('svg')&&!!c.querySelector('svg')};
        }""")
        assert actual['add'] in ('rgba(42, 152, 91, 0.12)','rgba(42, 152, 91, 0.2)'),actual
        assert actual['cancel'] in ('rgba(204, 69, 91, 0.12)','rgba(204, 69, 91, 0.2)'),actual
        dark='-dark-' in prefix
        assert actual['addColor']==('rgb(154, 213, 175)' if dark else 'rgb(36, 97, 63)'),actual
        assert actual['cancelColor']==('rgb(231, 166, 176)' if dark else 'rgb(138, 53, 69)'),actual
        assert actual['row'] and actual['icons'],actual
    # Real glass, no fake opaque surface.
    assert d.evaluate("e=>getComputedStyle(e).backdropFilter.includes('blur')")
    d.screenshot(path=OUT/f'{prefix}-{name}.png',animations='disabled')
    if name in ('discover-add-only','long-list-selection'):
        page.screenshot(path=OUT/f'{prefix}-{name}-viewport.png',animations='disabled')
    if actions.count():
        actions.scroll_into_view_if_needed()
        d.screenshot(path=OUT/f'{prefix}-{name}-actions.png',animations='disabled')
def metrics(ctx):return ctx.request.get(API+'/qa/quick-collection/metrics').json()
try:
    for _ in range(150):
        try:urllib.request.urlopen(ORIGIN,timeout=1).close();break
        except Exception:time.sleep(.2)
    else:raise RuntimeError('Synthetic app unavailable')
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.environ.get('QA_CHROMIUM_EXECUTABLE') or None)
        for locale in ('pt-BR','en'):
            labels=json.loads((ROOT/'i18n'/'locales'/locale/'quick-collection-add.json').read_text())
            for theme in ('dark','light'):
                for width,height in ((320,720),(390,844),(430,932),(1440,900)):
                    pre=f'{locale}-{theme}-{width}'
                    ctx=browser.new_context(viewport={'width':width,'height':height},has_touch=width<600,color_scheme=theme,service_workers='block',reduced_motion='reduce')
                    ctx.route('**/*',block);ctx.add_cookies([{'name':'moviemux-language','value':locale,'url':ORIGIN},{'name':'theme','value':theme,'url':ORIGIN}])
                    assert ctx.request.post(API+'/qa/quick-collection/reset').status==204
                    assert ctx.request.post(ORIGIN+'/api/login',headers={'Origin':ORIGIN},data={'email':'demo@moviemux.test','password':'fictional-test-only'}).ok
                    page=ctx.new_page();page.set_default_timeout(15000);errors=[]
                    page.on('pageerror',lambda e:errors.append(str(e)))
                    try:
                        page.goto(ORIGIN+'/movie/watchlist/list-1',wait_until='domcontentloaded');hydrate(page)
                        cards=page.locator('.mm-poster-card');expect(cards).to_have_count(4)
                        assert ctx.request.post(API+'/qa/quick-collection/extra',data={'enabled':True}).status==204
                        d=open_card(page,'.mm-poster-card',labels,expected=9)
                        radios=d.locator('.mm-quick-destination input');radios.first.focus();page.keyboard.press('Space')
                        for _ in range(8):page.keyboard.press('ArrowDown')
                        expect(radios.last).to_be_checked()
                        g=assert_selection(d);assert g['listOverflow'] and g['listScroll']>0 and g['selectedFocused'] and g['selectedLines']>=2 and g['selectedHeight']>44,g
                        expect(d.locator('.mm-quick-scroll-hint')).to_have_text(labels['scrollCollections'])
                        shot(page,d,pre,'long-list-selection',width,height)
                        d.get_by_role('button',name=labels['cancel'],exact=True).click();expect(d).to_have_count(0)
                        assert ctx.request.post(API+'/qa/quick-collection/extra',data={'enabled':False}).status==204
                        m=metrics(ctx);assert m['attaches']==0 and m['ratings']==0,m
                        d=open_card(page,'.mm-poster-card',labels)
                        choose(d,'QA Sem avaliar');d.get_by_role('button',name=labels['cancel'],exact=True).click();expect(d).to_have_count(0)
                        m=metrics(ctx);assert m['attaches']==0 and m['ratings']==0,m
                        d=open_card(page,'.mm-poster-card',labels)
                        choose(d,'QA Sem avaliar');expect(d.locator('.mm-quick-scores')).to_have_count(0)
                        expect(d.get_by_text(labels['noRatingPermission'])).to_be_visible()
                        d.locator('input[type=search]').fill('Cinema da galera');expect(d.locator('.mm-quick-destination')).to_have_count(1)
                        choose(d,'Cinema da galera')
                        d.locator('textarea').fill('Sessão de QA')
                        d.locator('.mm-quick-scores').get_by_role('button',name='0',exact=True).click()
                        expect(d.locator('.mm-quick-scores').get_by_role('button',name='0',exact=True)).to_have_attribute('aria-pressed','true')
                        expect(d.locator('button[type=submit]')).to_have_accessible_name(labels['add'])
                        expect(d.locator('button[type=submit]')).to_have_text(labels['addShort'])
                        shot(page,d,pre,'watchlist-draft',width,height)
                        d.locator('button[type=submit]').click()
                        expect(d.get_by_text(labels['added'],exact=True)).to_be_visible()
                        expect(d.get_by_text(labels['scoreSaved'].replace('{score}','0'),exact=True)).to_be_visible()
                        shot(page,d,pre,'watchlist-confirmed',width,height)
                        m=metrics(ctx);assert m['attaches']==1 and m['ratings']==1 and m['entries'][0]['score']==0 and m['entries'][0]['note']=='Sessão de QA',m
                        d.get_by_role('button',name=labels['done'],exact=True).click();expect(d).to_have_count(0)
                        expect(cards).to_have_count(4)
                        d=open_card(page,'.mm-poster-card',labels);choose(d,'Cinema da galera')
                        d.locator('.mm-quick-scores').get_by_role('button',name='10',exact=True).click()
                        d.locator('button[type=submit]').click()
                        expect(d.get_by_text(labels['present'],exact=True)).to_be_visible()
                        expect(d.get_by_text(labels['existingRating'],exact=True)).to_be_visible()
                        m=metrics(ctx);assert m['attaches']==1 and m['ratings']==1 and m['entries'][0]['score']==0,m
                        d.get_by_role('button',name=labels['done'],exact=True).click();expect(d).to_have_count(0)
                        page.goto(ORIGIN+'/movie/discover?movie=101',wait_until='domcontentloaded');hydrate(page)
                        summary=page.locator('dialog[open].mm-summary-dialog');expect(summary).to_be_visible()
                        summary.locator('.mm-summary-info .mm-quick-add-trigger').click();d=modal(page)
                        choose(d,'Clube de filmes')
                        d.locator('.mm-quick-scores').get_by_role('button',name='7',exact=True).click()
                        d.locator('button[type=submit]').click()
                        expect(d.get_by_text(labels['added'],exact=True)).to_be_visible()
                        expect(d.get_by_text(labels['ratingFailed'],exact=True)).to_be_visible()
                        shot(page,d,pre,'discover-partial',width,height)
                        m=metrics(ctx);assert m['attaches']==2 and m['ratings']==2 and m['entries'][1]['score'] is None,m
                        d.get_by_role('button',name=labels['checkRating'],exact=True).click()
                        expect(d.get_by_text(labels['ratingAbsent'],exact=True)).to_be_visible()
                        assert metrics(ctx)['ratings']==2
                        d.get_by_role('button',name=labels['retryRating'],exact=True).click()
                        expect(d.get_by_text(labels['scoreSaved'].replace('{score}','7'),exact=True)).to_be_visible()
                        shot(page,d,pre,'discover-rating-reconciled',width,height)
                        m=metrics(ctx);assert m['attaches']==2 and m['ratings']==3 and m['entries'][1]['score']==7 and m['reveals']==0 and m['watchlistWrites']==0,m
                        d.get_by_role('button',name=labels['done'],exact=True).click();expect(d).to_have_count(0);expect(summary).to_be_visible()
                        page.goto(ORIGIN+'/movie/discover',wait_until='domcontentloaded');hydrate(page)
                        d=open_card(page,'.mm-discover-card:has(a[href="/movie/discover?movie=102"])',labels)
                        choose(d,'QA Sem avaliar');expect(d.locator('.mm-quick-scores')).to_have_count(0)
                        g=assert_selection(d,short=True);expect(d.locator('.mm-quick-scroll-hint')).to_have_count(0)
                        shot(page,d,pre,'discover-add-only',width,height)
                        d.locator('button[type=submit]').click()
                        expect(d.get_by_text(labels['added'],exact=True)).to_be_visible()
                        m=metrics(ctx);assert m['attaches']==3 and m['ratings']==3 and m['entries'][2]['score'] is None and m['reveals']==0 and m['watchlistWrites']==0,m
                        d.get_by_role('button',name=labels['done'],exact=True).click();expect(d).to_have_count(0)
                        assert not errors,errors
                        results.append({'locale':locale,'theme':theme,'width':width,'zero':True,'duplicate':True,'partial':True,'ratingOnlyRetry':True,'addOnlyPermission':True,'readOnlyExcluded':True,'semanticActions':True,'shortListRowsFullyVisible':True,'longListSelectionVisible':True,'longNameTextContained':True,'rowsSeparated':True,'stickyHeaderFooter':True,'cancelWithoutWrite':True,'noRevealOrWatchlistWrite':True,'passed':True})
                    except Exception as e:
                        page.screenshot(path=OUT/f'{pre}-failure.png');(OUT/f'{pre}-failure-aria.txt').write_text(page.locator('body').aria_snapshot());results.append({'locale':locale,'theme':theme,'width':width,'passed':False,'error':str(e)});raise
                    finally:ctx.close()
        browser.close()
finally:
    (OUT/'report.json').write_text(json.dumps(results,ensure_ascii=False,indent=2))
    for proc in processes:proc.terminate()
    for proc in processes:
        try:proc.wait(timeout=10)
        except subprocess.TimeoutExpired:proc.kill()
    for log in logs:log.close()
