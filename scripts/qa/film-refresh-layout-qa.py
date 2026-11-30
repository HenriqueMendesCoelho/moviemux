"""Deterministic Chromium geometry check using only synthetic localhost fixture data."""
import asyncio, json, os, secrets, subprocess, time
from pathlib import Path
from urllib.parse import urlparse
from playwright.async_api import async_playwright
root=Path(__file__).resolve().parents[2]
out=root / 'qa-artifacts' / 'film-refresh'
out.mkdir(parents=True, exist_ok=True)
expect_stable=os.getenv('QA_EXPECT_STABLE') == 'true'
report=[]
origin='http://127.0.0.1:3180'
api='http://127.0.0.1:3181'
row='11111111-1111-4111-8111-111111111111'
entry='00000000-0000-4000-8000-000000000100'
env={**os.environ, 'HOST':'127.0.0.1','PORT':'3180','QA_API_PORT':'3181','QA_MOVIE_COUNT':'35','NUXT_API_UPSTREAM':api,'NUXT_SOCKET_UPSTREAM':'','NUXT_TRUSTED_ORIGINS':origin,'NUXT_PUBLIC_TURNSTILE_ENABLED':'false','NUXT_PUBLIC_LEGACY_FILM_HANDOFF_ENABLED':'true','NUXT_PUBLIC_RANKING_TMDB_PICKER_ENABLED':'true','NUXT_PUBLIC_TMDB_IMAGE_BASE':api+'/t/p','NUXT_APP_SECRET':secrets.token_urlsafe(48),'NUXT_SESSION_COOKIE_SECURE':'false','NODE_ENV':'production'}
measure="""() => {
 const sels=['.mm-detail-panel','.mm-film-average','.mm-film-ratings-layout','.mm-round-summary','.mm-reviews'];
 const boxes=Object.fromEntries(sels.map(s=>{const e=document.querySelector(s);return [s,e?{top:Math.round(e.getBoundingClientRect().top+window.scrollY),height:Math.round(e.getBoundingClientRect().height)}:null]}));
 return {height:document.documentElement.scrollHeight, scrollY:window.scrollY, boxes, busy:[...document.querySelectorAll('.mm-detail-panel [role=status]')].filter(e=>e.getClientRects().length).map(e=>e.textContent.trim().slice(0,80))}
}"""
async def main():
 logapi=open(out / 'fixture.log','w'); logapp=open(out / 'app.log','w')
 p1=subprocess.Popen(['node','scripts/qa/collections-mock-api.ts'],cwd=root,env=env,stdout=logapi,stderr=subprocess.STDOUT)
 p2=subprocess.Popen(['node','.output/server/index.mjs'],cwd=root,env=env,stdout=logapp,stderr=subprocess.STDOUT)
 try:
  async with async_playwright() as pw:
   browser=await pw.chromium.launch()
   for width in (1440,390):
    ctx=await browser.new_context(viewport={'width':width,'height':900 if width==1440 else 844},color_scheme='dark',service_workers='block',reduced_motion='reduce')
    delayed=False
    hits=[]
    async def route(r):
     u=urlparse(r.request.url)
     if u.scheme in ('data','blob','about') or (u.hostname=='127.0.0.1' and u.port in (3180,3181)):
      if delayed and u.path.startswith('/api/movies/collections/') and ('/library/' in u.path or '/aggregate' in u.path or '/reviews' in u.path):
       hits.append(u.path)
       await asyncio.sleep(.45)
      await r.continue_()
     elif u.hostname=='fonts.googleapis.com':
      await r.fulfill(status=200,content_type='text/css',body='')
     else: await r.abort()
    await ctx.route('**/*',route)
    await ctx.add_cookies([{'name':'moviemux-language','value':'pt-BR','url':origin},{'name':'theme','value':'dark','url':origin}])
    for _ in range(100):
     try:
      resp=await ctx.request.get(origin)
      if resp.ok: break
     except: pass
     await asyncio.sleep(.2)
    login=await ctx.request.post(origin+'/api/login',headers={'Origin':origin,'Content-Type':'application/json'},data={'email':'demo@moviemux.test','password':'fictional-test-only'})
    assert login.ok,login.status
    page=await ctx.new_page()
    await page.goto(origin+f'/movies/collections/{row}/films/{entry}')
    await page.locator('.mm-reviews .mm-rating-table').wait_for(timeout=15000)
    await page.locator('.mm-film-average').wait_for()
    await asyncio.sleep(.6)
    await page.locator('.mm-film-average').evaluate('(e)=>e.scrollIntoView({block:"center",behavior:"instant"})')
    await page.evaluate('document.fonts.ready')
    await asyncio.sleep(.25)
    before=await page.evaluate(measure)
    await page.screenshot(path=str(out / f'film-before-{width}.png'))
    delayed=True
    # Chromium visibility and focus events are coalesced or adjacent on real return.
    # Trigger their normal browser event handlers explicitly for deterministic focus return.
    await page.evaluate("() => {document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('focus'));}")
    snapshots=[]
    for i in range(21):
     await asyncio.sleep(.12)
     snap=await page.evaluate(measure); snapshots.append(snap)
     # A second wake signal just after the first cycle settled is still the
     # same tab-return burst. The first snapshot must remain authoritative.
     if expect_stable and i==11:
      await page.evaluate("window.dispatchEvent(new Event('focus'))")
     if i==2: await page.screenshot(path=str(out / f'film-during-{width}.png'))
    after=await page.evaluate(measure)
    await page.screenshot(path=str(out / f'film-after-{width}.png'))
    result={'width':width,'before':before,'after':after,'snapshots':snapshots,'requestPaths':hits}
    report.append(result)
    print(json.dumps(result,ensure_ascii=False),flush=True)
    delayed=False
    await page.goto(origin + '/movie/discover?movie=100')
    modal=page.locator('dialog.mm-summary-dialog')
    await modal.locator('.mm-movie-summary').wait_for(timeout=15000)
    await modal.locator('.mm-film-cast').wait_for(timeout=15000)
    await asyncio.sleep(.4)
    modal_measure = """() => {
      const rect = selector => {
        const el = document.querySelector(selector);
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return {top:Math.round(r.top),width:Math.round(r.width),height:Math.round(r.height),scrollHeight:el.scrollHeight,scrollTop:el.scrollTop};
      };
      return {dialog:rect('dialog.mm-summary-dialog'),header:rect('dialog.mm-summary-dialog .mm-modal-header'),stage:rect('dialog.mm-summary-dialog .mm-summary-stage'),movie:rect('.mm-movie-summary')};
    }"""
    dbefore=await page.evaluate(modal_measure)
    await page.screenshot(path=str(out / f'discover-before-{width}.png'))
    current=modal.locator('.mm-summary-watchlists .mm-popup-disclosure-trigger')
    anchored=await current.count()>0
    if anchored:
     await current.click()
     popup=modal.locator('.mm-disclosure-popup')
     await popup.wait_for(state='visible')
     assert await current.get_attribute('aria-expanded')=='true'
     assert await popup.evaluate('e=>getComputedStyle(e).position')=='absolute'
    else:
     # Historical baseline used native details/summary; retain comparison coverage.
     native=modal.locator('.mm-summary-watchlists summary')
     await native.click()
     assert await native.evaluate('e=>e.parentElement.open')
    await asyncio.sleep(.15)
    dafter=await page.evaluate(modal_measure)
    await page.screenshot(path=str(out / f'discover-disclosure-{width}.png'))
    result['discover']={'before':dbefore,'after':dafter,'dialog_open':await modal.evaluate('e=>e.open'),'anchored':anchored}
    if anchored:
     assert all(dbefore[key] is not None and dafter[key] is not None for key in dbefore), result
     # The absolute-positioned popup contributes to the header's overflow extent
     # (scrollHeight), even though its box, scroll position and all in-flow
     # content remain stable. Keep that diagnostic in the report; gate every
     # other field, including the actual dialog and stage scroll extents.
     assert max(abs(dbefore[key][metric]-dafter[key][metric]) for key in dbefore for metric in dbefore[key] if (key,metric)!=('header','scrollHeight'))<=2, result
     await current.press('Escape')
     await popup.wait_for(state='hidden')
     assert await current.get_attribute('aria-expanded')=='false'
     assert await modal.evaluate('e=>e.open')
     dclosed=await page.evaluate(modal_measure)
     result['discover']['after_close']=dclosed
     assert all(dclosed[key] is not None for key in dbefore), result
     assert max(abs(dbefore[key][metric]-dclosed[key][metric]) for key in dbefore for metric in dbefore[key])<=2, result
    await ctx.close()
   await browser.close()
  for result in report:
   base=result['before']; snapshots=result['snapshots']
   positions=[snap['boxes']['.mm-film-average'] for snap in snapshots]
   assert all(p is not None for p in positions), result
   drifts=[abs(p['top']-base['boxes']['.mm-film-average']['top']) for p in positions]
   height_drifts=[abs(s['height']-base['height']) for s in snapshots]
   review_drifts=[abs(s['boxes']['.mm-reviews']['top']-base['boxes']['.mm-reviews']['top']) for s in snapshots if s['boxes']['.mm-reviews']]
   result['max_average_shift_px']=max(drifts)
   result['max_document_shift_px']=max(height_drifts)
   result['max_review_shift_px']=max(review_drifts, default=0)
   if expect_stable:
    assert max(drifts + height_drifts + review_drifts) <= 2, result
    assert len([p for p in result['requestPaths'] if '/library/' in p]) == 1, result
   else:
    assert max(drifts + height_drifts + review_drifts) >= 10, result
   assert result['discover']['dialog_open'], result
 finally:
  (out / 'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
  p2.terminate();p1.terminate();p2.wait(timeout=10);p1.wait(timeout=10)
asyncio.run(main())
