"""Actual Chromium QA for private XP, all 19 insignias and manual Legacy.
Only fictional localhost fixture data; never connects to production.
"""
import json
import os
from pathlib import Path
import secrets
import subprocess
import time
from urllib.parse import urlparse
import urllib.request
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(os.environ.get("QA_PROGRESSION_OUT", ROOT / "qa-artifacts" / "progression"))
OUT.mkdir(parents=True, exist_ok=True)
APP_PORT = int(os.environ.get("QA_XP_APP_PORT", "3190"))
API_PORT = APP_PORT + 1
ORIGIN = f"http://127.0.0.1:{APP_PORT}"
API = f"http://127.0.0.1:{API_PORT}"
LEVEL = int(os.environ.get("QA_PROGRESSION_LEVEL", "93"))
env = {
    **os.environ, "HOST": "127.0.0.1", "PORT": str(APP_PORT),
    "QA_API_PORT": str(API_PORT), "QA_PROGRESSION_LEVEL": str(LEVEL),
    "NUXT_API_UPSTREAM": API, "NUXT_SOCKET_UPSTREAM": "",
    "NUXT_TRUSTED_ORIGINS": ORIGIN, "NUXT_PUBLIC_TURNSTILE_ENABLED": "false",
    "NUXT_APP_SECRET": secrets.token_urlsafe(48),
    "NUXT_SESSION_COOKIE_SECURE": "false", "NODE_ENV": "production",
}
results = []
def metric():
    with urllib.request.urlopen(API + "/qa/progression-metrics", timeout=2) as response:
        return json.load(response)["navigation_count"]

def ready():
    for _ in range(150):
        try:
            with urllib.request.urlopen(ORIGIN, timeout=1) as response:
                if response.status == 200: return
        except Exception: time.sleep(.2)
    raise RuntimeError("Fixture-backed app was not ready")

def block_external(route):
    url = urlparse(route.request.url)
    if url.scheme in ("blob", "data", "about") or (url.hostname == "127.0.0.1" and url.port in (APP_PORT, API_PORT)):
        route.continue_()
    elif url.hostname == "fonts.googleapis.com":
        route.fulfill(status=200, content_type="text/css", body="")
    else: route.abort()

def capture(page, filename, locator=None):
    page.evaluate("document.fonts.ready")
    if locator:
        locator.screenshot(path=str(OUT / filename), animations="disabled")
    else:
        page.evaluate("window.scrollTo({top:0,behavior:'instant'})")
        page.screenshot(path=str(OUT / filename), animations="disabled", full_page=True)

def navigation_snapshot(page):
    return page.evaluate("""() => {
      const app = document.querySelector('#__nuxt')?.__vue_app__;
      const globals = app?.config?.globalProperties;
      const router = globals?.$router;
      const pinia = globals?.$pinia;
      const routeName = name => typeof name === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(name) ? name : null;
      return {
        appMounted: Boolean(app), routerAvailable: Boolean(router),
        route: routeName(router?.currentRoute?.value?.name),
        authenticated: typeof pinia?.state?.value?.UserStore?.user?.isLoged === 'boolean'
          ? pinia.state.value.UserStore.user.isLoged : null,
        hydrating: typeof globals?.$nuxt?.isHydrating === 'boolean' ? globals.$nuxt.isHydrating : null,
        visibility: document.visibilityState,
        sameDocument: Boolean(window.__qaProgressionProbe),
        routeEvents: window.__qaProgressionProbe?.events || [],
      };
    }""")

def install_navigation_probe(page):
    page.evaluate("""() => {
      const app = document.querySelector('#__nuxt')?.__vue_app__;
      const router = app?.config?.globalProperties?.$router;
      const routeName = name => typeof name === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(name) ? name : null;
      window.__qaProgressionProbe = { events: [] };
      router?.afterEach((to, from, failure) => {
        if (window.__qaProgressionProbe?.events.length < 16)
          window.__qaProgressionProbe.events.push({to:routeName(to.name),from:routeName(from.name),failed:Boolean(failure)});
      });
    }""")

def verify_navigation_count(page, expected, stage, prefix, observed, before_state=None, expected_receipts=None):
    actual = metric()
    posts = sum(item["phase"] == "request" for item in observed)
    receipts = sum(item["phase"] == "response" and item["status"] == 200 for item in observed)
    receipt_mismatch = expected_receipts is not None and (posts != expected_receipts or receipts != expected_receipts)
    if actual != expected or receipt_mismatch:
        try:
            current = navigation_snapshot(page)
        except Exception:
            current = {"snapshotUnavailable": True}
        facts = {
            "stage": stage, "expected": expected, "actual": actual,
            "expectedReceipts": expected_receipts, "posts": posts, "successfulReceipts": receipts,
            "before": before_state, "after": current,
            "progressionPosts": observed[:20],
        }
        results.append({"failed": True, **facts})
        print(json.dumps(facts, ensure_ascii=False), flush=True)
        capture(page, prefix + "-navigation-failure.png")
        raise AssertionError(f"{stage}: expected {expected} progression writes, got {actual}; successful receipts {receipts}")

def wait_for_navigation_receipts(page, expected, expected_receipts, stage, prefix, observed, before_state):
    # Sync Playwright dispatches intercepted request callbacks while its API
    # runs. Python time.sleep blocks them, so keep this wait browser-aware.
    for _ in range(50):
        receipts = sum(item["phase"] == "response" and item["status"] == 200 for item in observed)
        if metric() == expected and receipts == expected_receipts:
            break
        page.wait_for_timeout(100)
    verify_navigation_count(page, expected, stage, prefix, observed, before_state, expected_receipts)

def assert_geometry(page, width):
    dims = page.evaluate("""() => ({
      document:document.documentElement.scrollWidth,body:document.body.scrollWidth,
      profile:document.querySelector('.xp-profile')?.scrollWidth,
      profileWidth:document.querySelector('.xp-profile')?.clientWidth
    })""")
    assert dims["document"] <= width + 2 and dims["body"] <= width + 2, dims
    if dims["profileWidth"] is not None:
        assert dims["profile"] <= dims["profileWidth"] + 2, dims
    return dims

def assert_gallery_closed(page):
    expect(page.locator(".xp-profile [role=progressbar]")).to_be_visible(timeout=12000)
    toggle=page.locator(".xp-gallery-toggle")
    expect(toggle).to_be_visible()
    expect(toggle).to_have_attribute("aria-expanded","false")
    expect(toggle).to_have_attribute("aria-controls","xp-gallery-content")
    expect(page.locator("#xp-gallery-content")).to_be_hidden()
    expect(page.locator(".xp-gallery-content, .xp-badge, .xp-legacy")).to_have_count(0)
    if LEVEL >= 10:
        expect(page.locator(".xp-status-box .xp-real-art")).to_have_count(1,timeout=12000)
    return toggle

def set_gallery(page,width,opened):
    toggle=page.locator(".xp-gallery-toggle")
    expect(toggle).to_have_attribute("aria-expanded","false" if opened else "true")
    if width < 761:
        bounds=toggle.bounding_box()
        assert bounds and bounds["height"] >= 44 and bounds["width"] >= 44,bounds
        toggle.tap()
    else:
        toggle.focus()
        expect(toggle).to_be_focused()
        toggle.press("Enter" if opened else "Space")
        expect(toggle).to_be_focused()
    expect(toggle).to_have_attribute("aria-expanded","true" if opened else "false")
    if opened:
        expect(page.locator("#xp-gallery-content")).to_be_visible()
        expect(page.locator("#xp-gallery-content > .xp-gallery-content")).to_be_visible()
        expect(page.locator(".xp-badge")).to_have_count(19)
    else:
        assert_gallery_closed(page)

logs = [open(OUT / "fixture.log", "w"), open(OUT / "app.log", "w")]
processes = [
    subprocess.Popen(["node", "scripts/qa/collections-mock-api.ts"], cwd=ROOT, env=env, stdout=logs[0], stderr=subprocess.STDOUT),
    subprocess.Popen(["node", ".output/server/index.mjs"], cwd=ROOT, env=env, stdout=logs[1], stderr=subprocess.STDOUT),
]
try:
    ready()
    with sync_playwright() as p:
        executable = os.environ.get("QA_CHROMIUM_EXECUTABLE")
        browser = p.chromium.launch(**({"executable_path": executable} if executable else {}))
        for locale in ("pt-BR", "en"):
            messages = json.loads((ROOT / "i18n/locales" / locale / "progression.json").read_text())
            account = json.loads((ROOT / "i18n/locales" / locale / "account.json").read_text())
            for theme in ("dark", "light"):
                for width in (320, 390, 1440):
                    height = {320:720, 390:844, 1440:900}[width]
                    context = browser.new_context(viewport={"width":width,"height":height}, color_scheme=theme, service_workers="block", reduced_motion="reduce", has_touch=width<761)
                    context.route("**/*", block_external)
                    context.add_cookies([
                        {"name":"theme","value":theme,"url":ORIGIN},
                        {"name":"moviemux-language","value":locale,"url":ORIGIN},
                    ])
                    response = context.request.post(ORIGIN+"/api/login", headers={"Origin":ORIGIN}, data={"email":"demo@moviemux.test","password":"fictional-test-only"})
                    assert response.ok, f"Fixture login {response.status}"
                    page = context.new_page()
                    errors = []
                    page.on("pageerror", lambda exc: errors.append(str(exc)))
                    observed = []
                    def observe_request(request):
                        if urlparse(request.url).path == "/api/progression/me/navigation" and request.method == "POST":
                            observed.append({"phase":"request"})
                    def observe_response(response):
                        if urlparse(response.url).path == "/api/progression/me/navigation" and response.request.method == "POST":
                            observed.append({"phase":"response","status":response.status})
                    def observe_failed(request):
                        if urlparse(request.url).path == "/api/progression/me/navigation" and request.method == "POST":
                            observed.append({"phase":"failed"})
                    page.on("request", observe_request)
                    page.on("response", observe_response)
                    page.on("requestfailed", observe_failed)
                    prefix=f"{locale}-{theme}-{width}-level{LEVEL}"
                    before = metric()
                    response = page.goto(ORIGIN+"/profile",wait_until="domcontentloaded")
                    assert response and response.ok
                    progress = page.locator(".xp-profile [role=progressbar]")
                    expect(progress).to_be_visible(timeout=12000)
                    page.wait_for_function("document.documentElement.dataset.theme === " + json.dumps(theme))
                    assert progress.get_attribute("aria-valuenow") == "63.5"
                    assert_gallery_closed(page)
                    page.wait_for_function("Boolean(document.querySelector('#__nuxt')?.__vue_app__)")
                    set_gallery(page,width,True)
                    earned = sum(LEVEL>=x for x in [10,20,30,40,50,60,70,80,90,100,200,300,400,500,600,700,800,900,1000])
                    expect(page.locator(".xp-badge.xp-earned")).to_have_count(earned)
                    expect(page.locator(".xp-legacy.xp-earned")).to_be_visible()
                    # Confirm actual scoped theme colors, not just theme attribute.
                    colors = page.evaluate("""() => {
                      const root = getComputedStyle(document.documentElement);
                      return {
                        root:root.color,
                        standard:root.getPropertyValue('--mm-text').trim(),
                        earned:getComputedStyle(document.querySelector('.xp-badge.xp-earned .xp-success')).color,
                        accent:getComputedStyle(document.querySelector('.xp-profile .xp-accent')).color
                      };
                    }""")
                    assert colors["earned"] == ("rgb(22, 100, 72)" if theme=="light" else "rgb(167, 243, 208)"), colors
                    assert colors["accent"] == ("rgb(101, 65, 173)" if theme=="light" else "rgb(216, 197, 255)"), colors
                    assert colors["root"] == ("rgb(32, 35, 54)" if theme=="light" else "rgb(240, 242, 250)"), colors
                    assert_geometry(page,width)
                    set_gallery(page,width,False)
                    # Initial URL and reload are read-only. Only a subsequent
                    # real hydrated router transition earns semantic XP.
                    page.wait_for_timeout(250)
                    verify_navigation_count(page, before, "Initial hydration must not award XP", prefix, observed, expected_receipts=0)
                    response = page.reload(wait_until="domcontentloaded")
                    assert response and response.ok
                    expect(progress).to_be_visible()
                    assert_gallery_closed(page)
                    page.wait_for_timeout(250)
                    verify_navigation_count(page, before, "Reload must not award XP", prefix, observed, expected_receipts=0)
                    install_navigation_probe(page)
                    before_transition = navigation_snapshot(page)
                    page.locator('a[href="/movie/discover"]:visible').first.click()
                    page.wait_for_url("**/movie/discover")
                    wait_for_navigation_receipts(page, before + 1, 1, "Expected one deliberate Discover transition", prefix, observed, before_transition)
                    page.go_back(wait_until="domcontentloaded")
                    page.wait_for_url("**/profile")
                    expect(progress).to_be_visible()
                    assert_gallery_closed(page)
                    wait_for_navigation_receipts(page, before + 2, 2, "Expected one deliberate return to Profile", prefix, observed, before_transition)
                    after = metric()
                    page.get_by_role("button", name=account["myDetails"], exact=True).click()
                    expect(page.locator(".mm-user-stats")).to_be_visible()
                    page.get_by_role("button", name=messages["title"], exact=True).click()
                    expect(progress).to_be_visible()
                    assert_gallery_closed(page)
                    page.get_by_role("button", name=messages["title"], exact=True).focus()
                    page.wait_for_timeout(250)
                    verify_navigation_count(page, after, "Tab changes/focus must not create navigation awards", prefix, observed, before_transition, expected_receipts=2)
                    capture(page, prefix+"-profile.png")
                    dims = assert_geometry(page, width)
                    closed_height=page.evaluate("document.documentElement.scrollHeight")
                    tabs = page.locator(".mm-account-tabs button").evaluate_all("""buttons =>
                      buttons.map(button => ({
                        nowrap:getComputedStyle(button).whiteSpace,
                        width:button.clientWidth,scroll:button.scrollWidth
                      }))
                    """)
                    assert all(tab["nowrap"] == "nowrap" and tab["scroll"] <= tab["width"] + 2 for tab in tabs), tabs
                    set_gallery(page,width,True)
                    expect(page.locator(".xp-badge.xp-earned .xp-real-art")).to_have_count(earned,timeout=12000)
                    expect(page.locator(".xp-legacy.xp-earned")).to_be_visible()
                    capture(page,prefix+"-profile-open.png")
                    assert_geometry(page,width)
                    expanded_height=page.evaluate("document.documentElement.scrollHeight")
                    assert expanded_height>closed_height+100,{"closed":closed_height,"expanded":expanded_height}
                    if width == 1440:
                        capture(page, prefix+"-badges.png", page.locator(".xp-gallery-content"))
                        capture(page, prefix+"-legacy.png", page.locator(".xp-legacy"))
                    set_gallery(page,width,False)
                    collapsed_height=page.evaluate("document.documentElement.scrollHeight")
                    assert abs(collapsed_height-closed_height)<=3,{"closed":closed_height,"collapsed":collapsed_height}
                    verify_navigation_count(page,after,"Gallery toggling must not create navigation awards",prefix,observed,expected_receipts=2)
                    if width in (390,1440):
                        response=page.goto(ORIGIN+"/adm",wait_until="domcontentloaded")
                        assert response and response.ok
                        # SSR already paints the tabs; wait for the real Vue app before
                        # clicking so a pre-hydration click is not mistaken for an app failure.
                        page.wait_for_function("Boolean(document.querySelector('#__nuxt')?.__vue_app__)")
                        all_users = page.get_by_role("button", name=account["allUsers"],exact=True)
                        all_users.click()
                        expect(all_users).to_have_attribute("aria-pressed", "true")
                        row=page.locator("table.mm-data-table tbody tr").last
                        expect(row).to_be_visible()
                        row.get_by_role("button", name=messages["manageLegacy"],exact=True).click()
                        # Repeated contexts use the same fixture; reset by revoking only if it was granted.
                        action=row.get_by_role("button",name=messages["grant"],exact=True)
                        revoke=row.get_by_role("button",name=messages["revoke"],exact=True)
                        expect(action.or_(revoke)).to_be_visible()
                        if revoke.is_visible():
                            revoke.click()
                            row.get_by_role("button",name=messages["confirmChange"],exact=True).click()
                            expect(action).to_be_visible()
                        action.click()
                        expect(row.get_by_text(messages["confirmGrant"].format(name="Outro cinéfilo"),exact=True)).to_be_visible()
                        capture(page,prefix+"-admin-confirm.png")
                        row.get_by_role("button",name=messages["confirmChange"],exact=True).click()
                        expect(revoke).to_be_visible()
                        expect(row.get_by_text(messages["legacySaved"],exact=True)).to_be_visible()
                        capture(page,prefix+"-admin-granted.png")
                        assert_geometry(page,width)
                        revoke.click()
                        row.get_by_role("button",name=messages["confirmChange"],exact=True).click()
                        expect(action).to_be_visible()
                    assert not errors, errors
                    results.append({"locale":locale,"theme":theme,"width":width,"level":LEVEL,"earned":earned,"geometry":dims,"navigation_once":True,"reload_read_only":True,"gallery_default_closed":True,"gallery_closed_height":closed_height,"gallery_expanded_height":expanded_height,"gallery_collapsed_height":collapsed_height,"legacy_admin":width in (390,1440)})
                    context.close()
                    print(prefix, "PASS", flush=True)
        browser.close()
finally:
    (OUT / "report.json").write_text(json.dumps(results,indent=2))
    for process in processes:
        process.terminate()
    for process in processes:
        try: process.wait(timeout=10)
        except subprocess.TimeoutExpired: process.kill()
    for log in logs: log.close()
