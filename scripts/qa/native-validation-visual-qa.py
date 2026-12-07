"""Real browser QA against synthetic localhost MovieMux data."""
from pathlib import Path
import json
import os
import secrets
import subprocess
import time
import urllib.request
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "qa-artifacts" / "native-validation"
OUT.mkdir(parents=True, exist_ok=True)
ORIGIN = "http://127.0.0.1:3100"
env = {**os.environ, "HOST": "127.0.0.1", "PORT": "3100", "QA_API_PORT": "3101",
       "NUXT_API_UPSTREAM": "http://127.0.0.1:3101", "NUXT_TRUSTED_ORIGINS": ORIGIN,
       "NUXT_PUBLIC_TURNSTILE_ENABLED": "false", "NUXT_SESSION_COOKIE_SECURE": "false",
       "NUXT_APP_SECRET": secrets.token_urlsafe(48), "NODE_ENV": "production"}
processes = [
    subprocess.Popen(["node", "scripts/qa/collections-mock-api.ts"], cwd=ROOT, env=env),
    subprocess.Popen(["node", ".output/server/index.mjs"], cwd=ROOT, env=env),
]
try:
    for _ in range(75):
        try:
            with urllib.request.urlopen(ORIGIN, timeout=2) as response:
                if response.status == 200:
                    break
        except OSError:
            time.sleep(1)
    else:
        raise RuntimeError("Fixture did not start")
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for locale in ("pt-BR", "en"):
            account = json.loads((ROOT / "i18n" / "locales" / locale / "account.json").read_text())
            components = json.loads((ROOT / "i18n" / "locales" / locale / "components.json").read_text())
            for theme in ("dark", "light"):
                for width in (390, 1440):
                    context = browser.new_context(viewport={"width": width, "height": 844 if width == 390 else 900},
                                                  color_scheme=theme, service_workers="block")
                    context.route("**/*", lambda r: r.continue_() if r.request.url.startswith(ORIGIN + "/") else r.abort())
                    context.add_cookies([{"name": "moviemux-language", "value": locale, "url": ORIGIN},
                                         {"name": "theme", "value": theme, "url": ORIGIN}])
                    page = context.new_page()
                    page.goto(ORIGIN, wait_until="networkidle")
                    email = page.locator('input[type="email"]').first
                    password = page.locator('input[type="password"]').first
                    requests = []
                    page.on("request", lambda req: requests.append(req.url) if req.method == "POST" else None)
                    page.get_by_role("button", name=account["signIn"], exact=True).click()
                    expect(email).to_have_attribute("aria-invalid", "true")
                    expect(password).to_have_attribute("aria-invalid", "true")
                    expect(email).to_be_focused()
                    expect(page.locator(".mm-native-error")).to_have_text(components["required"])
                    expect(page.locator(".mm-password-field .mm-error")).to_have_text(components["required"])
                    assert not any(url.endswith("/api/login") for url in requests)
                    page.screenshot(path=str(OUT / f"{locale}-{theme}-{width}-login.png"), full_page=True)
                    email.fill("incorrect")
                    expect(page.locator(".mm-native-error")).to_have_text(components["invalidEmail"])
                    email.fill("demo@moviemux.test")
                    expect(page.locator(".mm-native-error")).to_have_count(0)
                    password.fill("fictional-test-only")
                    expect(password).to_have_attribute("aria-invalid", "false")
                    page.get_by_role("button", name=account["forgotPassword"], exact=True).click()
                    page.locator("form").evaluate("(form) => form.requestSubmit()")
                    expect(page.locator(".mm-native-error")).to_have_text(components["required"])
                    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 2")
                    page.screenshot(path=str(OUT / f"{locale}-{theme}-{width}-forgot.png"), full_page=True)
                    context.close()
        browser.close()
finally:
    for process in processes:
        process.terminate()
    for process in processes:
        process.wait(timeout=10)
