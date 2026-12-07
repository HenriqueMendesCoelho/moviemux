"""Actual Chromium UI checks: localized film synopsis and canonical watchlist copy.

All requests use synthetic loopback fixture data; no provider or production access.
"""
import json
import os
import secrets
import subprocess
import time
import urllib.request
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "qa-artifacts" / "bilingual-watchlist-share"
OUT.mkdir(parents=True, exist_ok=True)
ORIGIN, API = "http://127.0.0.1:3260", "http://127.0.0.1:3261"
COLLECTION = "11111111-1111-4111-8111-111111111111"
ENTRY = "00000000-0000-4000-8000-000000000100"
PT = "Uma sinopse em português para o filme fictício."
EN = "An English synopsis for the fictional film."

env = {
    **os.environ, "HOST": "127.0.0.1", "PORT": "3260", "QA_API_PORT": "3261",
    "QA_MOVIE_COUNT": "12", "NUXT_API_UPSTREAM": API, "NUXT_SOCKET_UPSTREAM": "",
    "NUXT_TRUSTED_ORIGINS": ORIGIN, "NUXT_PUBLIC_TURNSTILE_ENABLED": "false",
    "NUXT_PUBLIC_TMDB_IMAGE_BASE": API + "/t/p",
    "NUXT_APP_SECRET": secrets.token_urlsafe(48), "NUXT_SESSION_COOKIE_SECURE": "false",
    "NODE_ENV": "production",
}
logs = [open(OUT / f"{name}.log", "w") for name in ("fixture", "app")]
processes = [
    subprocess.Popen(["node", file], cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT)
    for file, log in zip(("scripts/qa/collections-mock-api.ts", ".output/server/index.mjs"), logs)
]
results = []

def ready():
    for _ in range(150):
        try:
            urllib.request.urlopen(ORIGIN, timeout=1).close()
            return
        except Exception:
            time.sleep(0.2)
    raise RuntimeError("Fixture failed to start")

def block(route):
    url = urlparse(route.request.url)
    if f"{url.scheme}://{url.netloc}" in (ORIGIN, API, "ws://127.0.0.1:3260") or url.scheme in ("data", "about", "blob"):
        route.continue_()
    elif url.hostname == "fonts.googleapis.com":
        route.fulfill(status=200, content_type="text/css", body="")
    else:
        route.abort()

def translated_response(route):
    response = route.fetch()
    assert response.ok, response.status
    payload = response.json()
    payload.update(description_pt_br=PT, description_en=EN)
    route.fulfill(response=response, json=payload)

try:
    ready()
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for locale in ("pt-BR", "en"):
            for theme in ("dark", "light"):
                for width, height in ((390, 844), (1440, 900)):
                    prefix = f"{locale}-{theme}-{width}"
                    context = browser.new_context(
                        viewport={"width": width, "height": height}, color_scheme=theme,
                        service_workers="block", reduced_motion="reduce",
                    )
                    context.grant_permissions(["clipboard-read", "clipboard-write"], origin=ORIGIN)
                    context.route("**/*", block)
                    context.add_cookies([
                        {"name": "moviemux-language", "value": locale, "url": ORIGIN},
                        {"name": "theme", "value": theme, "url": ORIGIN},
                    ])
                    login = context.request.post(
                        ORIGIN + "/api/login", headers={"Origin": ORIGIN},
                        data={"email": "demo@moviemux.test", "password": "fictional-test-only"},
                    )
                    assert login.ok, login.status
                    page = context.new_page()
                    page.set_default_timeout(15000)
                    page.route(f"**/api/movies/collections/{COLLECTION}/library/{ENTRY}", translated_response)
                    page.route("**/api/movie/tmdb/100/summary", translated_response)
                    try:
                        page.goto(ORIGIN + "/movie/watchlist/list-1", wait_until="domcontentloaded")
                        button = page.locator(".mm-copy-list-link")
                        expect(button).to_be_visible()
                        # A component success style must never recolor the root or page heading.
                        colors = page.evaluate("""() => {
                          const root=document.documentElement;
                          const probe=document.createElement('span');
                          probe.style.color='var(--mm-text)';
                          document.body.append(probe);
                          const expected=getComputedStyle(probe).color;
                          probe.remove();
                          return {root:getComputedStyle(root).color, heading:getComputedStyle(document.querySelector('.mm-list-heading h1')).color, expected};
                        }""")
                        assert colors["root"] == colors["expected"], colors
                        assert colors["heading"] == colors["expected"], colors
                        expect(button).to_have_attribute("aria-label", "Copy link" if locale == "en" else "Copiar link")
                        rect = button.bounding_box()
                        assert rect and rect["height"] >= 44 and rect["x"] >= 0 and rect["x"] + rect["width"] <= width + 2
                        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 2")
                        page.screenshot(path=OUT / f"{prefix}-share.png", animations="disabled")
                        button.click()
                        expect(page.get_by_text("Link copied" if locale == "en" else "Link copiado", exact=True)).to_be_visible()
                        assert page.evaluate("navigator.clipboard.readText()") == ORIGIN + "/movie/watchlist/list-1"
                        page.goto(
                            f"{ORIGIN}/movies/collections/{COLLECTION}/films/{ENTRY}",
                            wait_until="domcontentloaded",
                        )
                        expect(page.locator(".mm-synopsis").first).to_have_text(EN if locale == "en" else PT)
                        page.screenshot(path=OUT / f"{prefix}-collection-synopsis.png", animations="disabled")
                        page.goto(ORIGIN + "/movie/discover?movie=100", wait_until="domcontentloaded")
                        expect(page.locator(".mm-summary-dialog .mm-synopsis")).to_have_text(EN if locale == "en" else PT)
                        page.screenshot(path=OUT / f"{prefix}-discover-synopsis.png", animations="disabled")
                        results.append({"locale": locale, "theme": theme, "width": width, "passed": True})
                    except Exception as exc:
                        page.screenshot(path=OUT / f"{prefix}-failure.png")
                        results.append({"locale": locale, "theme": theme, "width": width, "passed": False, "error": str(exc)})
                        raise
                    finally:
                        context.close()
        browser.close()
finally:
    (OUT / "report.json").write_text(json.dumps(results, ensure_ascii=False, indent=2))
    for process in processes:
        process.terminate()
    for process in processes:
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
    for log in logs:
        log.close()
