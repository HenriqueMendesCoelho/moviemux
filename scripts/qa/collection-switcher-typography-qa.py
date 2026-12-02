"""Actual synthetic Chromium acceptance for the contextual collection selector."""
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
OUT = ROOT / 'qa-artifacts' / 'collection-switcher'
OUT.mkdir(parents=True, exist_ok=True)
ORIGIN = 'http://127.0.0.1:3280'
API = 'http://127.0.0.1:3281'
HOME = '/movies/collections/11111111-1111-4111-8111-111111111111'
OTHER = '/movies/collections/22222222-2222-4222-8222-222222222222'
env = {**os.environ, 'HOST': '127.0.0.1', 'PORT': '3280', 'QA_API_PORT': '3281',
       'QA_MOVIE_COUNT': '14', 'NUXT_API_UPSTREAM': API, 'NUXT_SOCKET_UPSTREAM': '',
       'NUXT_TRUSTED_ORIGINS': ORIGIN, 'NUXT_PUBLIC_TURNSTILE_ENABLED': 'false',
       'NUXT_PUBLIC_TMDB_IMAGE_BASE': API + '/t/p', 'NUXT_APP_SECRET': secrets.token_urlsafe(48),
       'NUXT_SESSION_COOKIE_SECURE': 'false', 'NODE_ENV': 'production'}
logs = [open(OUT / name, 'w') for name in ('api.log', 'app.log')]
processes = [subprocess.Popen(['node', file], cwd=ROOT, env=env, stdout=log,
                              stderr=subprocess.STDOUT)
             for file, log in zip(('scripts/qa/collections-mock-api.ts',
                                   '.output/server/index.mjs'), logs)]
records = []

def block(route):
    url = urlparse(route.request.url)
    if url.scheme in ('blob', 'data', 'about') or f'{url.scheme}://{url.netloc}' in (ORIGIN, API):
        route.continue_()
    elif url.hostname == 'fonts.googleapis.com':
        route.fulfill(status=200, content_type='text/css', body='')
    else:
        route.abort()

def dimensions(element):
    box = element.bounding_box()
    assert box and box['height'] >= 43.5 and box['width'] >= 43.5, box
    return box

def font_size(element):
    return float(element.evaluate('e => parseFloat(getComputedStyle(e).fontSize)'))

try:
    for _ in range(100):
        try:
            urllib.request.urlopen(ORIGIN, timeout=1).close()
            break
        except Exception:
            time.sleep(.2)
    else:
        raise RuntimeError('Synthetic server unavailable')
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for locale in ('pt-BR', 'en'):
            for theme in ('dark', 'light'):
                for width, height in ((320, 720), (390, 844), (430, 932), (1440, 900)):
                    prefix = f'{locale}-{theme}-{width}'
                    context = browser.new_context(viewport={'width': width, 'height': height},
                                                  color_scheme=theme, has_touch=width < 600,
                                                  device_scale_factor=1, reduced_motion='reduce',
                                                  service_workers='block')
                    context.route('**/*', block)
                    context.add_cookies([{'name': 'theme', 'value': theme, 'url': ORIGIN},
                                         {'name': 'moviemux-language', 'value': locale, 'url': ORIGIN}])
                    login = context.request.post(ORIGIN + '/api/login', headers={'Origin': ORIGIN},
                                                 data={'email': 'demo@moviemux.test',
                                                       'password': 'fictional-test-only'})
                    assert login.ok, login.status
                    page = context.new_page()
                    page.set_default_timeout(12000)
                    errors = []
                    page.on('pageerror', lambda error: errors.append(str(error)))
                    try:
                        response = page.goto(ORIGIN + HOME, wait_until='domcontentloaded')
                        assert response and response.ok
                        page.wait_for_function("() => {const app=document.querySelector('#__nuxt')?.__vue_app__;return Boolean(app)&&app.config.globalProperties?.$nuxt?.isHydrating!==true}")
                        expect(page.locator('html')).to_have_attribute('data-theme', theme)
                        trigger = page.locator('h1 .mm-switcher')
                        expect(trigger).to_be_visible()
                        initial_font = font_size(trigger)
                        trigger.click()
                        dialog = page.locator('dialog.mm-switch-modal[open]')
                        expect(dialog).to_be_visible()
                        assert dialog.evaluate("e => e.parentElement === document.body && !e.closest('h1')")
                        heading = dialog.locator('.mm-modal-header h2')
                        label = dialog.locator('.mm-switch-label')
                        search = dialog.locator('input[type=search]')
                        close = dialog.locator('.mm-modal-header button')
                        rows = dialog.locator('.mm-switch-list a')
                        expect(rows).to_have_count(2)
                        expect(rows.first).to_have_attribute('aria-current', 'page')
                        preferred = rows.first.locator('small')
                        expect(preferred).to_be_visible()
                        metrics = {'title': font_size(heading), 'label': font_size(label),
                                   'search': font_size(search), 'row': font_size(rows.first),
                                   'preferred': font_size(preferred)}
                        assert 23 <= metrics['title'] <= 25, metrics
                        assert all(13.5 <= metrics[key] <= 16.5 for key in ('label','search','row')), metrics
                        assert 11.5 <= metrics['preferred'] <= 12.5, metrics
                        for item in (search, close, rows.first, rows.last, dialog.locator('.mm-switch-directory')):
                            dimensions(item)
                        box = dialog.bounding_box()
                        assert box and box['x'] >= 0 and box['x'] + box['width'] <= width + 1, box
                        assert dialog.evaluate('e => e.scrollWidth <= e.clientWidth + 1')
                        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
                        assert font_size(trigger) == initial_font
                        page.screenshot(path=str(OUT / f'{prefix}-open.png'), animations='disabled')
                        search.fill('Clube')
                        expect(rows).to_have_count(1)
                        expect(rows.first).to_contain_text('Clube de filmes')
                        page.screenshot(path=str(OUT / f'{prefix}-filtered.png'), animations='disabled')
                        page.keyboard.press('Escape')
                        expect(dialog).to_have_count(0)
                        expect(trigger).to_be_focused()
                        trigger.click()
                        expect(dialog).to_be_visible()
                        expect(rows).to_have_count(2)
                        close.click()
                        expect(dialog).to_have_count(0)
                        expect(trigger).to_be_focused()
                        trigger.click()
                        expect(rows).to_have_count(2)
                        rows.last.click()
                        page.wait_for_url(ORIGIN + OTHER)
                        expect(dialog).to_have_count(0)
                        assert not errors, errors
                        records.append({'locale': locale, 'theme': theme, 'width': width,
                                        'font_px': metrics, 'focus_return': True,
                                        'navigation': True, 'passed': True})
                    except Exception as error:
                        page.screenshot(path=str(OUT / f'{prefix}-failure.png'))
                        records.append({'locale': locale, 'theme': theme, 'width': width,
                                        'error': str(error), 'passed': False})
                        raise
                    finally:
                        context.close()
        browser.close()
finally:
    (OUT / 'report.json').write_text(json.dumps(records, indent=2))
    for proc in processes:
        proc.terminate()
        try:
            proc.wait(timeout=10)
        except subprocess.TimeoutExpired:
            proc.kill()
    for log in logs:
        log.close()
