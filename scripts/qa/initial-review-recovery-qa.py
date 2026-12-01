"""Real Chromium fault acceptance for the initial revealed review list (localhost only)."""

import asyncio
import json
import os
from pathlib import Path
import secrets
import subprocess
from urllib.parse import urlparse

from playwright.async_api import async_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "qa-artifacts" / "initial-review-recovery"
OUT.mkdir(parents=True, exist_ok=True)
ORIGIN = "http://127.0.0.1:3180"
API = "http://127.0.0.1:3181"
RANK = "11111111-1111-4111-8111-111111111111"
REVEALED = "00000000-0000-4000-8000-000000000100"
HIDDEN = "00000000-0000-4000-8000-000000000101"
env = {
    **os.environ,
    "HOST": "127.0.0.1",
    "PORT": "3180",
    "QA_API_PORT": "3181",
    "QA_MOVIE_COUNT": "35",
    "QA_CAST_ONLY": "true",
    "NUXT_API_UPSTREAM": API,
    "NUXT_SOCKET_UPSTREAM": "",
    "NUXT_TRUSTED_ORIGINS": ORIGIN,
    "NUXT_PUBLIC_TURNSTILE_ENABLED": "false",
    "NUXT_PUBLIC_TMDB_IMAGE_BASE": API + "/t/p",
    "NUXT_APP_SECRET": secrets.token_urlsafe(48),
    "NUXT_SESSION_COOKIE_SECURE": "false",
    "NODE_ENV": "production",
}


async def main():
    report = []
    with open(OUT / "api.log", "w") as al, open(OUT / "app.log", "w") as fl:
        fixture = subprocess.Popen(
            ["node", "scripts/qa/collections-mock-api.ts"], cwd=ROOT, env=env, stdout=al, stderr=subprocess.STDOUT
        )
        app = subprocess.Popen(
            ["node", ".output/server/index.mjs"], cwd=ROOT, env=env, stdout=fl, stderr=subprocess.STDOUT
        )
        try:
            async with async_playwright() as pw:
                browser = await pw.chromium.launch()
                for theme in ("dark", "light"):
                    for width in (390, 1440):
                        ctx = await browser.new_context(
                            viewport={"width": width, "height": 844 if width == 390 else 900},
                            color_scheme=theme,
                            service_workers="block",
                            reduced_motion="reduce",
                        )
                        mode = "ordinary"
                        hits = []
                        errors = []

                        async def route(r):
                            u = urlparse(r.request.url)
                            if u.scheme in ("data", "about", "blob"):
                                await r.continue_()
                            elif u.hostname == "127.0.0.1" and u.port in (3180, 3181):
                                if u.path.startswith("/api/movies/collections/") and u.path.endswith("/reviews"):
                                    hits.append({"path": u.path, "query": u.query})
                                    if mode == "persistent" or (mode == "transient" and len(hits) == 1):
                                        await r.fulfill(
                                            status=502,
                                            content_type="application/json",
                                            body=json.dumps({"statusCode": 502, "message": "API unavailable"}),
                                        )
                                        return
                                await r.continue_()
                            elif u.hostname == "fonts.googleapis.com":
                                await r.fulfill(status=200, content_type="text/css", body="")
                            else:
                                await r.abort()

                        await ctx.route("**/*", route)
                        await ctx.add_cookies([
                            {"name": "moviemux-language", "value": "pt-BR", "url": ORIGIN},
                            {"name": "theme", "value": theme, "url": ORIGIN},
                        ])
                        for _ in range(100):
                            try:
                                if (await ctx.request.get(ORIGIN)).ok:
                                    break
                            except Exception:
                                pass
                            await asyncio.sleep(.2)
                        login = await ctx.request.post(
                            ORIGIN + "/api/login",
                            headers={"Origin": ORIGIN, "Content-Type": "application/json"},
                            data={"email": "demo@moviemux.test", "password": "fictional-test-only"},
                        )
                        assert login.ok, login.status
                        page = await ctx.new_page()
                        page.on("pageerror", lambda error: errors.append(str(error)))
                        table = page.locator(".mm-reviews")
                        url = ORIGIN + f"/movies/collections/{RANK}/films/{REVEALED}"
                        try:
                            for scenario, expected in (("ordinary", 1), ("transient", 2), ("persistent", 2)):
                                mode = scenario
                                hits.clear()
                                response = await page.goto(url, wait_until="domcontentloaded")
                                assert response and response.ok
                                await expect(table).to_be_visible()
                                if scenario == "persistent":
                                    await expect(table.locator("[role=alert]")).to_be_visible(timeout=15000)
                                    await expect(table.locator(".mm-rating-table")).to_have_count(0)
                                    await page.wait_for_timeout(600)
                                    assert len(hits) == expected, hits
                                    mode = "ordinary"
                                    await table.locator("[role=alert] button").click()
                                await expect(table.locator(".mm-rating-table tbody tr")).to_have_count(3, timeout=15000)
                                await expect(table.locator("[role=alert]")).to_have_count(0)
                                await expect(table).to_have_attribute("aria-busy", "false")
                                assert len(hits) == expected + (scenario == "persistent"), hits
                                assert all(hit == hits[0] for hit in hits), hits
                                await table.scroll_into_view_if_needed()
                                await page.screenshot(path=str(OUT / f"{theme}-{width}-{scenario}.png"))
                                report.append({"theme": theme, "width": width, "scenario": scenario, "requests": len(hits)})
                            hits.clear()
                            response = await page.goto(ORIGIN + f"/movies/collections/{RANK}/films/{HIDDEN}")
                            assert response and response.ok
                            await expect(page.locator(".mm-manual-reveal")).to_be_visible()
                            await expect(page.locator(".mm-reviews")).to_have_count(0)
                            await page.wait_for_timeout(600)
                            assert hits == [], hits
                            assert not errors, errors
                            report.append({"theme": theme, "width": width, "scenario": "hidden", "requests": 0})
                        except Exception:
                            await page.screenshot(path=str(OUT / f"{theme}-{width}-failure.png"), full_page=True)
                            report.append({"theme": theme, "width": width, "failed": mode, "hits": hits, "pageErrors": errors})
                            raise
                        finally:
                            await ctx.close()
                await browser.close()
        finally:
            (OUT / "report.json").write_text(json.dumps(report, indent=2))
            for process in (app, fixture):
                process.terminate()
                process.wait(timeout=15)


asyncio.run(main())
