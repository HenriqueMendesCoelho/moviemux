"""Chromium E2E for mini-profile inside the owner-only followers dialog."""
import os
import secrets
import subprocess
import time
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[2]
ORIGIN, API = "http://127.0.0.1:3312", "http://127.0.0.1:3313"
LIST = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
FOLLOWER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb"
PUBLIC_LIST = "cccccccc-cccc-4ccc-8ccc-cccccccccccc"
ENV = {
    **os.environ,
    "HOST": "127.0.0.1",
    "PORT": "3312",
    "QA_API_PORT": "3313",
    "QA_WATCHLIST_INTERSECTION": "true",
    "QA_MINI_PROFILE_FOLLOWER": "true",
    "NUXT_API_UPSTREAM": API,
    "NUXT_SOCKET_UPSTREAM": "",
    "NUXT_TRUSTED_ORIGINS": ORIGIN,
    "NUXT_PUBLIC_TURNSTILE_ENABLED": "false",
    "NUXT_PUBLIC_TMDB_IMAGE_BASE": API + "/t/p",
    "NUXT_APP_SECRET": secrets.token_urlsafe(48),
    "NUXT_SESSION_COOKIE_SECURE": "false",
    "NODE_ENV": "production",
}


def route_local(route):
    url = urlparse(route.request.url)
    if url.netloc in ("127.0.0.1:3312", "127.0.0.1:3313") or url.scheme in ("data", "about", "blob"):
        route.continue_()
    else:
        route.abort()


with (
    subprocess.Popen(["node", "scripts/qa/collections-mock-api.ts"], cwd=ROOT, env=ENV) as mock,
    subprocess.Popen(["node", ".output/server/index.mjs"], cwd=ROOT, env=ENV) as app,
):
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.getenv("MOVIEMUX_QA_CHROMIUM") or None)
            for locale, width in [("pt-BR", 390), ("en", 1440)]:
                ctx = browser.new_context(viewport={"width": width, "height": 900}, service_workers="block")
                ctx.route("**/*", route_local)
                ctx.add_cookies([{"name": "moviemux-language", "value": locale, "url": ORIGIN}])
                for _ in range(150):
                    try:
                        login = ctx.request.post(
                            ORIGIN + "/api/login", headers={"Origin": ORIGIN},
                            data={"email": "demo@moviemux.test", "password": "fictional-test-only"},
                            timeout=1500,
                        )
                        assert login.ok, login.status
                        break
                    except Exception as error:
                        if _ == 149:
                            raise error
                        time.sleep(.2)
                pt = locale == "pt-BR"
                page = ctx.new_page()
                profile_requests = []
                page.on("request", lambda request: profile_requests.append(request.url) if "/mini-profiles/" in request.url else None)
                page.goto(ORIGIN + "/movie/watchlist/" + LIST, wait_until="domcontentloaded")
                followers_title = "Seguidores" if pt else "Followers"
                page.get_by_role("button", name=followers_title, exact=True).click()
                dialog = page.get_by_role("dialog", name=followers_title)
                trigger = dialog.get_by_role("button", name="Caio Fixture", exact=True)
                expect(trigger).to_be_visible()
                assert not profile_requests
                trigger.click()
                panel = dialog.get_by_role("region")
                expect(panel).to_be_visible()
                expect(panel.get_by_text("Seguidores das listas:" if pt else "Watchlist followers:")).to_be_visible()
                expect(panel.get_by_text("2", exact=True)).to_be_visible()
                expect(panel.get_by_role("link",name="Lista pública de teste")).to_be_visible()
                assert profile_requests == [ORIGIN + "/api/mini-profiles/watchlist-follower/" + LIST + "/" + FOLLOWER]
                rect = panel.bounding_box()
                assert rect and rect["x"] >= 0 and rect["x"] + rect["width"] <= width
                page.keyboard.press("Escape")
                expect(panel).to_have_count(0)
                expect(dialog).to_be_visible()
                expect(trigger).to_be_focused()
                trigger.click()
                expect(panel.get_by_role("link",name="Lista pública de teste")).to_be_visible()
                panel.get_by_role("link",name="Lista pública de teste").click()
                expect(page).to_have_url(ORIGIN + "/movie/watchlist/" + PUBLIC_LIST)
                expect(panel).to_have_count(0)
                print(f"{locale} {width}px: owner can open follower profile, follow public-list link, and close independently", flush=True)
                ctx.close()
            browser.close()
    finally:
        mock.terminate()
        app.terminate()
