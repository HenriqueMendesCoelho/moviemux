"""Browser XP event smoke test using only synthetic loopback data."""
import os
import secrets
import subprocess
import time
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "qa-artifacts" / "xp-events"
ORIGIN, API = "http://127.0.0.1:3292", "http://127.0.0.1:3293"
ENV = {
    **os.environ, "HOST": "127.0.0.1", "PORT": "3292", "QA_API_PORT": "3293",
    "QA_XP_EVENTS": "true", "NUXT_API_UPSTREAM": API, "NUXT_SOCKET_UPSTREAM": "",
    "NUXT_TRUSTED_ORIGINS": ORIGIN, "NUXT_PUBLIC_TURNSTILE_ENABLED": "false",
    "NUXT_PUBLIC_TMDB_IMAGE_BASE": API + "/t/p", "NUXT_APP_SECRET": secrets.token_urlsafe(48),
    "NUXT_SESSION_COOKIE_SECURE": "false", "NODE_ENV": "production",
}

def block_external(route):
    url = urlparse(route.request.url)
    if url.netloc in ("127.0.0.1:3292", "127.0.0.1:3293") or url.scheme in ("data", "about", "blob"):
        route.continue_()
    elif url.hostname == "fonts.googleapis.com":
        route.fulfill(status=200, content_type="text/css", body="")
    else:
        route.abort()

def wait_ready():
    for _ in range(100):
        try:
            urllib.request.urlopen(ORIGIN, timeout=1).close()
            return
        except OSError:
            time.sleep(.2)
    raise RuntimeError("Nuxt failed to start")

def check(browser, locale, width):
    pt = locale == "pt-BR"
    context = browser.new_context(
        viewport={"width": width, "height": 850}, reduced_motion="reduce", service_workers="block",
        timezone_id="America/Sao_Paulo" if pt else "UTC",
    )
    try:
        context.route("**/*", block_external)
        context.add_cookies([{"name": "moviemux-language", "value": locale, "url": ORIGIN}])
        login = context.request.post(
            ORIGIN + "/api/login", headers={"Origin": ORIGIN},
            data={"email": "demo@moviemux.test", "password": "fictional-test-only"},
        )
        assert login.ok, login.status
        page = context.new_page()
        page.set_default_timeout(8000)
        page.on("pageerror", lambda error: print("pageerror:", error, flush=True))
        def active(response):
            return response.url.endswith("/api/progression/events/active")
        with page.expect_response(active):
            page.goto(ORIGIN + "/profile", wait_until="domcontentloaded")
        notice = page.locator(".xp-event-notice")
        expect(notice.get_by_role("heading")).to_have_text("Festival de teste")
        expect(notice.get_by_role("status")).to_have_text("Evento · XP em dobro" if pt else "Event · Double XP")
        notice.locator("summary").click()
        assert notice.evaluate("(node) => getComputedStyle(node).animationName") == "none"
        assert not any(word in notice.inner_text().lower() for word in ["60 segundos", "60 seconds", "cooldown", "teto"])
        bounds = notice.bounding_box()
        assert bounds and bounds["x"] >= 0 and bounds["x"] + bounds["width"] <= width + 1
        page.screenshot(path=OUT / f"{locale}-{width}-announcement.png", animations="disabled")
        with page.expect_response(active):
            page.reload(wait_until="domcontentloaded")
        expect(notice).to_have_count(0)
        page.goto(ORIGIN + "/adm", wait_until="domcontentloaded")
        page.wait_for_function("document.querySelector('#__nuxt')?.__vue_app__?.config.globalProperties?.$nuxt?.isHydrating === false")
        with page.expect_response(lambda response: response.url.endswith("/api/progression/events")) as listed:
            page.get_by_role("button", name="Eventos de XP" if pt else "XP events", exact=True).click()
        assert listed.value.ok, (listed.value.status, listed.value.text())
        title = "Cinema de teste " + locale
        page.get_by_label("Nome do evento" if pt else "Event name").fill(title)
        start = (datetime.now(timezone.utc) + timedelta(days=2)).replace(hour=20, minute=30, second=0, microsecond=0)
        end = start + timedelta(hours=1)
        page.get_by_label("Começa em" if pt else "Starts at").fill(start.strftime("%Y-%m-%dT%H:%M"))
        page.get_by_label("Termina em" if pt else "Ends at").fill(end.strftime("%Y-%m-%dT%H:%M"))
        with page.expect_request(lambda request: request.method == "POST" and request.url.endswith("/api/progression/events")) as pending:
            page.get_by_role("button", name="Agendar evento ×2" if pt else "Schedule ×2 event", exact=True).click()
        offset = timedelta(hours=3 if pt else 0)
        posted = pending.value.post_data_json
        assert datetime.fromisoformat(posted["starts_at"].replace("Z", "+00:00")) == start + offset
        assert datetime.fromisoformat(posted["ends_at"].replace("Z", "+00:00")) == end + offset
        expect(page.get_by_role("status").filter(has_text="Evento de XP agendado." if pt else "XP event scheduled.")).to_be_visible()
        row = page.get_by_role("listitem").filter(has_text=title)
        cancel = "Cancelar evento" if pt else "Cancel event"
        row.get_by_role("button", name=cancel, exact=True).click()
        page.get_by_role("dialog").get_by_role("button", name=cancel, exact=True).click()
        expect(row.get_by_text("Cancelado" if pt else "Canceled", exact=True)).to_be_visible()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 2")
        page.screenshot(path=OUT / f"{locale}-{width}-admin.png", animations="disabled")
    finally:
        context.close()

OUT.mkdir(parents=True, exist_ok=True)
with open(OUT / "fixture.log", "w") as mock_log, open(OUT / "nuxt.log", "w") as nuxt_log:
    servers = [
        subprocess.Popen(["node", file], cwd=ROOT, env=ENV, stdout=log, stderr=subprocess.STDOUT)
        for file, log in [("scripts/qa/collections-mock-api.ts", mock_log), (os.getenv("MOVIEMUX_QA_SERVER", ".output/server/index.mjs"), nuxt_log)]
    ]
    try:
        wait_ready()
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch(executable_path=os.getenv("MOVIEMUX_QA_CHROMIUM") or None)
            try:
                for locale, width in [("pt-BR", 390), ("en", 1440)]:
                    check(browser, locale, width)
                    print(f"{locale} {width}px passed.")
            finally:
                browser.close()
    finally:
        for server in servers:
            server.terminate()
        for server in servers:
            try:
                server.wait(timeout=10)
            except subprocess.TimeoutExpired:
                server.kill()
