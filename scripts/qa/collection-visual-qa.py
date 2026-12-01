"""Reproducible real-browser QA. Only synthetic localhost data is used."""
from __future__ import annotations

import json
import os
from pathlib import Path
import secrets
import subprocess
import time
import urllib.request
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "qa-artifacts" / "collections"
OUT.mkdir(parents=True, exist_ok=True)
ORIGIN = "http://127.0.0.1:3100"
API = "http://127.0.0.1:3101"
COLLECTION = "11111111-1111-4111-8111-111111111111"
REPEAT = "22222222-2222-4222-8222-222222222222"
ENTRY = "00000000-0000-4000-8000-000000000100"
HOME = f"/movies/collections/{COLLECTION}"
DETAIL = f"{HOME}/films/{ENTRY}"
CAST_ONLY = os.getenv("QA_CAST_ONLY") == "true"
WIDTHS = [320, 390, 1440] if CAST_ONLY else [320, 360, 390, 768, 1024, 1440, 1920]
HEIGHTS = {320: 720, 360: 800, 390: 844, 768: 1024, 1024: 768, 1440: 900, 1920: 1080}
SCREEN_TARGETS = [
    ("directory", "/movies/collections", ".mm-ranking-card"),
    ("home", HOME, ".mm-poster-grid .mm-poster-card"),
    ("film", DETAIL, ".mm-own-rating"),
    ("rounds", f"/movies/collections/{REPEAT}/films/{ENTRY}", ".mm-round-choice"),
    ("statistics", f"{HOME}/statistics", ".mm-stats-grid"),
    ("settings", f"{HOME}/settings", "#collection-name"),
    ("add", f"{HOME}/add", ".mm-catalog-search"),
    ("discover-reference", "/movie/discover", ".mm-discover-card"),
    ("watchlists-reference", "/movie/watchlist", ".mm-list-card"),
    ("watchlist-detail", "/movie/watchlist/list-1", ".mm-search-input"),
    ("profile", "/profile", ".xp-profile [role=progressbar]"),
    ("admin", "/adm", ".mm-administration-tabs"),
]
labels = {
    "en": {"rating_edit": "Edit my rating", "rating_save": "Save changes", "sign_in": "Sign in to Movie Mux"},
    "pt-BR": {"rating_edit": "Editar minha nota", "rating_save": "Salvar alterações", "sign_in": "Entrar no Movie Mux"},
}
# Read the actual locale strings when possible; selectors are anchored to the target page.
for locale in labels:
    data = json.loads((ROOT / "i18n" / "locales" / locale / "ranking-own-rating.json").read_text())
    labels[locale]["rating_edit"] = data["edit"]
    labels[locale]["rating_save"] = data["save"]
    labels[locale]["account"] = json.loads((ROOT / "i18n" / "locales" / locale / "account.json").read_text())
    labels[locale]["registration"] = json.loads((ROOT / "i18n" / "locales" / locale / "registration-admin.json").read_text())
    labels[locale]["components"] = json.loads((ROOT / "i18n" / "locales" / locale / "components.json").read_text())
    labels[locale]["catalog"] = json.loads((ROOT / "i18n" / "locales" / locale / "catalog.json").read_text())
    labels[locale]["manual"] = json.loads((ROOT / "i18n" / "locales" / locale / "manual-catalog.json").read_text())

env = {
    **os.environ,
    "HOST": "127.0.0.1",
    "PORT": "3100",
    "QA_API_PORT": "3101",
    "QA_MOVIE_COUNT": "35",
    "QA_LONG_TITLES": "true",
    "NUXT_API_UPSTREAM": API,
    "NUXT_SOCKET_UPSTREAM": "http://127.0.0.1:3102",
    "NUXT_TRUSTED_ORIGINS": ORIGIN,
    "NUXT_PUBLIC_TURNSTILE_ENABLED": "false",
    "NUXT_PUBLIC_LEGACY_FILM_HANDOFF_ENABLED": "true",
    "NUXT_PUBLIC_RANKING_TMDB_PICKER_ENABLED": "true",
    "NUXT_PUBLIC_TMDB_IMAGE_BASE": API + "/t/p",
    "NUXT_APP_SECRET": secrets.token_urlsafe(48),
    "NUXT_SESSION_COOKIE_SECURE": "false",
    "NODE_ENV": "production",
}
# No env secrets are printed, and neither server binds to a public interface.
logs = [open(OUT / name, "w") for name in ("fixture.log", "socket.log", "app.log")]
processes = [
    subprocess.Popen(["node", "scripts/qa/collections-mock-api.ts"], cwd=ROOT, env=env, stdout=logs[0], stderr=subprocess.STDOUT),
    subprocess.Popen(["node", "scripts/qa/realtime-socket-fixture.mjs"], cwd=ROOT, env=env, stdout=logs[1], stderr=subprocess.STDOUT),
    subprocess.Popen(["node", ".output/server/index.mjs"], cwd=ROOT, env=env, stdout=logs[2], stderr=subprocess.STDOUT),
]
results: list[dict[str, object]] = []
blocked: set[str] = set()
errors: list[str] = []


def wait_server():
    for _ in range(150):
        try:
            with urllib.request.urlopen("http://127.0.0.1:3102/qa/state", timeout=1) as socket_health:
                assert socket_health.status == 200 and isinstance(json.load(socket_health), dict)
            with urllib.request.urlopen(ORIGIN, timeout=1) as r:
                if r.status == 200:
                    return
        except Exception:
            time.sleep(0.2)
    raise RuntimeError("Local fixture-backed app and synthetic socket did not become ready")


def block_external(route):
    parsed = urlparse(route.request.url)
    if parsed.scheme in ("data", "blob", "about") or (
        parsed.scheme == "http" and parsed.hostname == "127.0.0.1" and parsed.port in (3100, 3101)
    ):
        route.continue_()
    else:
        blocked.add(f"{parsed.scheme}://{parsed.netloc}")
        # Fonts are decorative external assets; substitute an empty stylesheet in
        # offline QA instead of inflating the application-error count.
        if parsed.scheme == "https" and parsed.hostname == "fonts.googleapis.com":
            route.fulfill(status=200, content_type="text/css", body="")
        else:
            route.abort()


def assert_glass(locator, min_alpha=0.35, max_alpha=0.66, require_gradient=True):
    paint = locator.evaluate("""el => {
      const layer = getComputedStyle(el, '::before');
      const foreground = getComputedStyle(el);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 1;
      const ctx = canvas.getContext('2d');
      const alpha = color => {
        ctx.clearRect(0, 0, 1, 1);
        ctx.fillStyle = color;
        ctx.fillRect(0, 0, 1, 1);
        return ctx.getImageData(0, 0, 1, 1).data[3] / 255;
      };
      return {
        supported: CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)'),
        alpha: alpha(layer.backgroundColor),
        foregroundAlpha: alpha(foreground.backgroundColor),
        standard: layer.getPropertyValue('backdrop-filter'),
        prefixed: layer.getPropertyValue('-webkit-backdrop-filter'),
        foregroundFilter: foreground.backdropFilter,
        foregroundPrefixed: foreground.getPropertyValue('-webkit-backdrop-filter'),
        pointer: layer.pointerEvents,
        image: layer.backgroundImage
      };
    }""")
    assert (not require_gradient or paint["image"] != "none") and paint["pointer"] == "none", paint
    assert paint["foregroundAlpha"] < 0.05, f"Opaque foreground prevents glass: {paint}"
    assert paint["foregroundFilter"] in ("none", "") and paint["foregroundPrefixed"] in ("none", ""), paint
    if paint["supported"]:
        assert min_alpha < paint["alpha"] < max_alpha, f"Insufficient real translucency: {paint}"
        assert "blur(" in paint["standard"] or "blur(" in paint["prefixed"], paint
    else:
        assert paint["alpha"] > 0.95, f"Missing opaque fallback: {paint}"


def assert_tailwind_layout(page):
    container = page.locator(".mm-container.tw\\:min-w-0").first
    path = urlparse(page.url).path
    scoped_route = path.startswith("/movies/collections/") and "/films/" in path
    if scoped_route:
        assert container.count(), "Missing compiled scoped collection container"
    if container.count():
        layout = container.evaluate("""el => {
          const s = getComputedStyle(el);
          return { maxWidth: s.maxWidth, minWidth: s.minWidth, padding: s.padding, legacyFilm: el.classList.contains("mm-film-detail"), scopedFilm: el.classList.contains("mm-scoped-film") };
        }""")
        assert layout["scopedFilm"] == scoped_route, f"Unexpected collection detail context on {path}: {layout}"
        expected_max = "1120px" if layout["scopedFilm"] or layout["legacyFilm"] else "1600px"
        assert layout["maxWidth"] == expected_max and layout["minWidth"] == "0px", layout
    panels = page.locator(".mm-glass-panel:visible")
    if panels.count():
        assert_glass(panels.first)
    ambient = page.evaluate("""() => getComputedStyle(document.body).backgroundImage""")
    assert ambient.count("radial-gradient") >= 3, f"Missing stronger ambient gradients: {ambient}"



def open_page(page, path, target):
    response = page.goto(ORIGIN + path, wait_until="domcontentloaded")
    assert response is not None and response.ok, f"{path}: {response.status if response else 'no response'}"
    expect(page.locator(target).first).to_be_visible(timeout=10000)
    if path.endswith("/settings"):
        tabs = page.locator(".mm-settings-tabs button")
        expect(tabs).to_have_count(5)
        assert tabs.evaluate_all("els => els.map(el => el.getAttribute('aria-controls'))") == [
            "collection-settings-general", "collection-settings-members",
            "collection-settings-admission", "collection-settings-integrations", "collection-settings-recovery",
        ]
        expect(page.locator("#collection-name")).to_have_value("Cinema da galera")
    if "/films/" in path:
        expect(page.locator(".mm-rating-table tbody tr").first).to_be_visible()
        expect(page.locator(".mm-rating-table tbody tr")).to_have_count(3)
        expect(page.locator(".mm-own-rating p").first).to_be_visible()
        expect(page.locator(".mm-own-rating .mm-btn-primary, .mm-own-rating .mm-button-primary")).to_be_enabled()
        expect(page.locator(".mm-reviews")).to_have_attribute("aria-busy", "false")
    if path in ("/movies/collections", HOME, "/movie/discover", "/movie/watchlist/list-1"):
        toolbar = page.locator(".mm-browse-toolbar")
        expect(toolbar).to_be_visible()
        expect(toolbar.locator(".mm-toolbar-search-control input")).to_be_visible()
        expect(toolbar.locator(".mm-toolbar-label")).to_be_visible()
        dimensions = toolbar.evaluate("""el => ({
          display: getComputedStyle(el).display,
          border: getComputedStyle(el).borderRadius,
          padding: getComputedStyle(el).padding,
          bg: getComputedStyle(el).backgroundColor,
          searchBorder: getComputedStyle(el.querySelector('.mm-toolbar-search-control')).borderRadius
        })""")
        assert dimensions["border"] == "16px" and dimensions["searchBorder"] == "10px" and dimensions["display"] == "grid" and dimensions["padding"] == "16px", dimensions
        assert_glass(toolbar)
    if path.endswith("/statistics"):
        expect(page.locator(".apexcharts-bar-series").first).to_be_visible()
        expect(page.locator(".mm-genre-bars li").first).to_be_visible()
        expect(page.locator(".mm-personal")).to_be_visible()
    assert urlparse(page.url).path == (HOME if path == "/movies/collections/start" else path), f"Unexpected URL for {path}: {page.url}"
    if path.startswith("/movies/collections") and not path.endswith("/statistics"):
        expect(page.locator(".mm-nav-link.mm-nav-context-active").first).to_have_attribute("aria-current", "location")
    if path != "/":
        expect(page.locator(".mm-topbar")).to_be_visible()
        nav = page.locator(".mm-topbar").evaluate("""el => {
          const bg = getComputedStyle(el, '::before');
          return {
            supported: CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)'),
            standard: bg.getPropertyValue('backdrop-filter'),
            prefixed: bg.getPropertyValue('-webkit-backdrop-filter'),
            background: bg.backgroundImage,
            foreground: getComputedStyle(el).backdropFilter
          };
        }""")
        assert nav["background"] != "none", f"Missing navigation tinted fallback: {nav}"
        if nav["supported"]:
            assert "blur(" in nav["standard"] or "blur(" in nav["prefixed"], f"Missing supported decorative blur: {nav}"
        assert nav["foreground"] in ("none", ""), f"Navigation foreground unexpectedly filtered: {nav}"
        assert_glass(page.locator(".mm-topbar"))
        if page.viewport_size["width"] > 760:
            expect(page.locator(".mm-sidebar .mm-brand .mm-accent")).to_have_text("Mux")
            expect(page.locator(".mm-sidebar .mm-nav-link svg").first).to_be_visible()
            expect(page.locator(".mm-sidebar .mm-user")).to_be_visible()
            assert_glass(page.locator(".mm-sidebar"))
        else:
            expect(page.locator(".mm-topbar-brand")).to_contain_text("MovieMux")
            expect(page.locator(".mm-mobile-menu")).to_be_visible()
    assert_tailwind_layout(page)
    page.evaluate("document.fonts.ready")
    # Wait for visible first-view images to resolve or show the application fallback.
    page.evaluate("""() => Promise.all([...document.images].filter(img => {
      const rect = img.getBoundingClientRect();
      return rect.bottom > 0 && rect.top < innerHeight && img.loading !== 'lazy';
    }).map(img => img.decode().catch(() => undefined)))""")


def screenshot(page, locale, theme, width, name):
    if name in ("login", "registration", "forgot-password", "password-reset"):
        assert_tailwind_layout(page)
    dims = page.evaluate(
        """() => ({ viewport: innerWidth, document: document.documentElement.scrollWidth,
                      body: document.body.scrollWidth, title: document.title,
                      actualLocale: document.documentElement.lang, actualTheme: document.documentElement.dataset.theme })"""
    )
    results.append({"locale": locale, "theme": theme, "width": width, "page": name, **dims})
    fn = OUT / f"{locale}-{theme}-{width}-{name}.png"
    full_page = name not in ("home", "home-library", "discover-reference") or (name != "home-library" and width in (390, 1440))
    if name.startswith("reveal-") or name.startswith("cast-") or name.startswith("fab-") or "recent-" in name or name.endswith("-back-hover") or name.endswith("-suggestions") or name.startswith("add-unified") or name.startswith("film-entry-note"):
        full_page = False
    page.screenshot(path=str(fn), full_page=full_page, animations="disabled", timeout=10000)
    assert dims["document"] <= width + 2, f"Horizontal overflow: {name}/{locale}/{theme}/{width}: {dims}"
    assert dims["body"] <= width + 2, f"Body overflow: {name}/{locale}/{theme}/{width}: {dims}"
    assert dims["actualLocale"] == locale, f"Unexpected locale: {dims}"
    assert dims["actualTheme"] == theme, f"Unexpected theme: {dims}"


def capture_public(page, locale, theme, width):
    account = labels[locale]["account"]
    page.goto(ORIGIN, wait_until="networkidle")
    expect(page.locator('input[type="email"]').first).to_be_visible()
    screenshot(page, locale, theme, width, "login")
    if width not in (390, 1440):
        return
    page.get_by_role("button", name=account["createMyAccount"], exact=True).click()
    expect(page.get_by_role("heading", name=account["signupTitle"], exact=True)).to_be_visible()
    screenshot(page, locale, theme, width, "registration")
    page.goto(ORIGIN, wait_until="networkidle")
    page.get_by_role("button", name=account["forgotPassword"], exact=True).click()
    expect(page.get_by_role("heading", name=account["recoverTitle"], exact=True)).to_be_visible()
    screenshot(page, locale, theme, width, "forgot-password")
    page.goto(ORIGIN + "/password/change/" + "A" * 200, wait_until="networkidle")
    expect(page.get_by_role("heading", name=account["newPasswordTitle"], exact=True)).to_be_visible()
    screenshot(page, locale, theme, width, "password-reset")
    page.goto(ORIGIN + "/offline.html", wait_until="domcontentloaded")
    expect(page.locator("main h1")).to_be_visible()
    screenshot(page, locale, theme, width, "offline")
    page.goto(ORIGIN, wait_until="networkidle")

def capture_account_tabs(page, locale, theme, width, name):
    if width not in (390, 1440):
        return
    account = labels[locale]["account"]
    if name == "profile":
        page.get_by_role("button", name=account["myDetails"], exact=True).click()
        expect(page.locator(".mm-user-stats")).to_be_visible()
        screenshot(page, locale, theme, width, "profile-details")
        page.get_by_role("button", name=account["security"], exact=True).click()
        expect(page.locator(".mm-profile-panel").get_by_label(account["currentPassword"], exact=True)).to_be_visible()
        screenshot(page, locale, theme, width, "profile-security")
    elif name == "admin":
        page.get_by_role("button", name=account["allUsers"], exact=True).click()
        expect(page.locator("table.mm-data-table tbody tr").first).to_be_visible()
        screenshot(page, locale, theme, width, "admin-users")
        page.get_by_role("button", name=account["invitations"], exact=True).click()
        expect(page.locator("table.mm-data-table tbody tr").first).to_be_visible()
        screenshot(page, locale, theme, width, "admin-invites")
        page.get_by_role("button", name=labels[locale]["registration"]["tab"], exact=True).click()
        expect(page.locator(".registration-requests li").first).to_be_visible()
        screenshot(page, locale, theme, width, "admin-registration")
        page.get_by_role("button", name=labels[locale]["manual"]["tab"], exact=True).click()
        expect(page.locator(".mm-manual-fields")).to_be_visible()
        screenshot(page, locale, theme, width, "admin-manual-catalog")

def exercise_toolbars(page, locale):
    open_page(page, "/movies/collections", ".mm-ranking-card")
    search = page.locator("#directory-search")
    search.fill("Cinema")
    expect(page.locator(".mm-ranking-card")).to_have_count(1)
    page.locator(".mm-search-clear").click()
    expect(search).to_have_value("")
    expect(page.locator(".mm-ranking-card")).to_have_count(2)
    open_page(page, "/movie/discover", ".mm-discover-card")
    search = page.locator("#discover-search")
    search.fill("Sol")
    page.locator(".mm-search-submit").click()
    expect(page.locator(".mm-discover-card").first).to_be_visible()
    page.locator(".mm-search-clear").click()
    expect(search).to_have_value("")
    open_page(page, "/movie/watchlist/list-1", ".mm-search-input")
    search = page.locator("#watchlist-search")
    search.fill("Sol")
    expect(page.locator(".mm-poster-slot")).to_have_count(1)
    page.locator(".mm-search-clear").click()
    expect(search).to_have_value("")
    expect(page.locator(".mm-poster-slot")).to_have_count(4)
    checkbox = page.locator(".mm-choice")
    expect(checkbox).to_be_visible()
    assert checkbox.evaluate("el => getComputedStyle(el).appearance") == "none"
    results.append({"flow": "directory/discover/watchlist toolbar interactions", "locale": locale, "passed": True})

def scroll_to_fab(page):
    trigger = page.locator(".mm-fab-trigger")
    expect(trigger).not_to_be_visible()
    page.locator(".mm-load-more").scroll_into_view_if_needed()
    expect(page.locator(".mm-poster-grid .mm-poster-card")).to_have_count(35, timeout=15000)
    page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")
    expect(trigger).to_be_visible()
    return trigger


def focus_style(locator):
    return locator.evaluate("""el => {
      const visible = el.matches(':focus-visible');
      const s = getComputedStyle(el);
      return { visible, width: parseFloat(s.outlineWidth),
               style: s.outlineStyle, offset: parseFloat(s.outlineOffset), color: s.outlineColor };
    }""")


def assert_compact_keyboard_focus(locator):
    # DOM focus can resolve before the newly focused element paints authored CSS.
    expect(locator).to_have_css("outline-width", "1px")
    expect(locator).to_have_css("outline-offset", "1px")
    expect(locator).to_have_css("outline-style", "solid")
    focus = focus_style(locator)
    assert focus["visible"] and focus["width"] == 1 and focus["style"] == "solid" and focus["offset"] == 1, focus


def assert_pointer_focus(locator):
    focus = focus_style(locator)
    assert not focus["visible"] and (focus["style"] == "none" or focus["width"] <= 1), focus



def exercise_fab(page, locale, theme, width):
    components = labels[locale]["components"]
    catalog = labels[locale]["catalog"]
    # Keep the current loaded home and make visible viewport captures, not a full-page reposition.
    page.evaluate("window.scrollTo(0, 0)")
    trigger = scroll_to_fab(page)
    expect(trigger).to_have_accessible_name(components["quickActions"])
    expect(trigger).to_have_attribute("aria-expanded", "false")
    assert trigger.evaluate("el => getComputedStyle(el.closest('.mm-collection-fab')).position === 'fixed' && getComputedStyle(el.closest('.mm-collection-fab')).display === 'flex'")
    bounds = trigger.bounding_box()
    assert bounds and bounds["x"] >= 0 and bounds["x"] + bounds["width"] <= width and bounds["y"] + bounds["height"] <= HEIGHTS[width]
    if width in (390, 1440):
        screenshot(page, locale, theme, width, "fab-closed")
    # Pointer activation must not paint the former chunky keyboard ring.
    trigger.click()
    panel = page.locator(".mm-fab-panel")
    expect(panel).to_be_visible()
    assert_pointer_focus(trigger)
    assert_glass(panel, 0.68, 0.85)
    if width in (390, 1440):
        # Keep actual posters behind the glass instead of only the end-of-page clearance.
        page.evaluate("""() => {
          const cards = [...document.querySelectorAll('.mm-poster-grid .mm-poster-card')];
          const candidates = cards.slice(7, -5).filter(card => card.getBoundingClientRect().right > innerWidth - 300);
          const card = candidates[Math.floor(candidates.length / 2)];
          if (card) window.scrollTo(0, scrollY + card.getBoundingClientRect().top - innerHeight + 220);
        }""")
        expect(trigger).to_be_visible()
        expect(panel).to_be_visible()
        page.evaluate("""() => Promise.all([...document.images].filter(img => {
          const r = img.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight;
        }).map(img => img.decode().catch(() => undefined)))""")
        screenshot(page, locale, theme, width, "fab-open-over-content")
    trigger.click()
    expect(panel).not_to_be_visible()
    page.evaluate("window.scrollTo(0, document.documentElement.scrollHeight)")
    trigger.focus()
    trigger.press("Enter")
    expect(trigger).to_have_attribute("aria-expanded", "true")
    panel = page.locator(".mm-fab-panel")
    expect(panel).to_be_visible()
    expect(panel.get_by_role("button", name=components["backTop"])).to_be_visible()
    expect(panel.get_by_role("button", name=catalog["addMovie"])).to_be_visible()
    expect(panel.get_by_role("link", name=components["collectionSettings"])).to_have_attribute("href", HOME + "/settings")
    assert_glass(panel, 0.68, 0.85)
    assert_compact_keyboard_focus(trigger)
    if width in (390, 1440):
        screenshot(page, locale, theme, width, "fab-open")
    trigger.press("Tab")
    back_top = panel.get_by_role("button", name=components["backTop"])
    expect(back_top).to_be_focused()
    assert_compact_keyboard_focus(back_top)
    if width == 1440 and locale == "pt-BR":
        page.emulate_media(forced_colors="active")
        expect(back_top).to_have_css("outline-width", "2px")
        expect(back_top).to_have_css("outline-style", "solid")
        forced = focus_style(back_top)
        assert forced["visible"] and forced["width"] == 2 and forced["style"] == "solid", forced
        fallback = panel.evaluate("""el => {
          const s = getComputedStyle(el, '::before');
          return { color: s.backgroundColor, blur: s.backdropFilter, prefixed: s.getPropertyValue('-webkit-backdrop-filter') };
        }""")
        assert fallback["color"].startswith("rgb(") and fallback["blur"] in ("none", "") and fallback["prefixed"] in ("none", ""), fallback
        page.emulate_media(forced_colors="none")
    page.keyboard.press("Escape")
    expect(panel).not_to_be_visible()
    expect(trigger).to_be_focused()
    trigger.click()
    if width == 390:
        page.locator("#collection-search").evaluate("el => el.focus({preventScroll:true})")
        expect(trigger).not_to_be_visible()
        page.locator("#collection-search").evaluate("el => el.blur()")
        expect(trigger).to_be_visible()
        expect(panel).not_to_be_visible()
        trigger.click()
    panel.get_by_role("button", name=components["backTop"]).click()
    expect(trigger).not_to_be_visible()
    expect(page.locator(".mm-collection-heading h1")).to_be_focused()
    assert page.evaluate("window.scrollY") < 5
    results.append({"locale": locale, "theme": theme, "width": width, "flow": "collection-fab-scroll-keyboard", "passed": True})


def exercise_fab_permissions(page, locale):
    variants = [
        ("33333333-3333-4333-8333-333333333333", False, False),
        ("44444444-4444-4444-8444-444444444444", True, False),
        ("55555555-5555-4555-8555-555555555555", False, True),
        ("66666666-6666-4666-8666-666666666666", True, False),
    ]
    for collection, add, settings in variants:
        path = f"/movies/collections/{collection}"
        open_page(page, path, ".mm-poster-grid .mm-poster-card")
        trigger = scroll_to_fab(page)
        trigger.click()
        panel = page.locator(".mm-fab-panel")
        expect(panel).to_be_visible()
        assert_glass(panel, 0.68, 0.85)
        assert_pointer_focus(trigger)
        for target, allowed in ((panel.locator("button.mm-fab-add"), add), (panel.locator(f'a[href="{path}/settings"]'), settings)):
            if allowed:
                expect(target).to_be_visible()
            else:
                expect(target).to_have_count(0)
        expect(panel.get_by_role("button")).to_have_count(1 + int(add))
        if add:
            panel.locator("button.mm-fab-add").click()
            expect(page.locator(".mm-collection-add-dialog")).to_be_visible()
            expect(page).to_have_url(ORIGIN + path + "?add=1")
            page.keyboard.press("Escape")
            expect(page.locator(".mm-collection-add-dialog")).not_to_be_visible()
            expect(page).to_have_url(ORIGIN + path)
        elif settings:
            panel.locator(f'a[href="{path}/settings"]').click()
            expect(page).to_have_url(ORIGIN + path + "/settings")
            expect(page.locator(".mm-fab-trigger")).not_to_be_visible()
    results.append({"locale": locale, "flow": "collection-fab-permission-variants", "passed": True})


def exercise_flow(page, locale):
    open_page(page, "/movies/collections/start", ".mm-poster-card")
    assert page.url.endswith(HOME), "Preferred collection was not selected"
    page.locator(".mm-load-more").scroll_into_view_if_needed()
    expect(page.locator(".mm-poster-grid .mm-poster-card")).to_have_count(35, timeout=15000)
    search = page.locator("#collection-search")
    search.fill("Sol")
    search.press("Enter")
    expect(page.locator(".mm-poster-grid .mm-poster-card h3").first).to_contain_text("Sol")
    first = page.locator(".mm-poster-grid .mm-poster-card a").first
    film_href = first.get_attribute("href")
    first.click()
    expect(page.locator(".mm-own-rating")).to_be_visible(timeout=10000)
    page.get_by_role("button", name=labels[locale]["rating_edit"], exact=True).click()
    page.locator(".mm-score-option").filter(has_text="9").click()
    page.get_by_role("button", name=labels[locale]["rating_save"], exact=True).click()
    expect(page.locator(".mm-own-rating")).to_contain_text("9")
    # Click the contextual back link, not a global navigation destination.
    page.locator(".mm-detail-back").click()
    expect(page.locator("#collection-search")).to_have_value("Sol")
    assert film_href and film_href.startswith(HOME + "/films/")
    open_page(page, HOME + "/settings", "#collection-name")
    open_page(page, HOME + "/add", ".mm-catalog-search")
    results.append({"flow": "preferred/search/detail/rating/back/settings/add", "locale": locale, "passed": True})


try:
    wait_server()
    with sync_playwright() as p:
        browser = p.chromium.launch()
        for locale in ("pt-BR", "en"):
            for theme in ("dark", "light"):
                for width in WIDTHS:
                    context = browser.new_context(
                        viewport={"width": width, "height": HEIGHTS[width]},
                        color_scheme=theme,
                        service_workers="block",
                        reduced_motion="reduce",
                    )
                    context.route("**/*", block_external)
                    context.add_cookies([
                        {"name": "moviemux-language", "value": locale, "url": ORIGIN},
                        {"name": "theme", "value": theme, "url": ORIGIN},
                    ])
                    page = context.new_page()
                    page.set_default_timeout(12000)
                    page.set_default_navigation_timeout(18000)
                    print(f"QA {locale}/{theme}/{width}", flush=True)
                    start_errors = len(errors)
                    http_failures = []
                    def observe_response(response):
                        parsed = urlparse(response.url)
                        if f"{parsed.scheme}://{parsed.netloc}" == ORIGIN and response.status >= 400:
                            http_failures.append({"path": parsed.path, "method": response.request.method, "status": response.status})
                    page.on("response", observe_response)
                    page.on("pageerror", lambda e: errors.append(str(e)))
                    page.on("console", lambda message: errors.append(message.text) if message.type == "error" else None)
                    try:
                        try:
                            if not CAST_ONLY and width != 320:
                                capture_public(page, locale, theme, width)
                        except Exception as exc:
                            results.append({"locale": locale, "theme": theme, "width": width, "page": "public-account", "error": str(exc)})
                            page.screenshot(path=str(OUT / f"{locale}-{theme}-{width}-public-account-failure.png"), full_page=True)
                        # Independently exercise actual login UI in both locales.
                        if not CAST_ONLY and theme == "dark" and width == 1440:
                            try:
                                page.goto(ORIGIN, wait_until="networkidle")
                                email = page.locator('input[type="email"]').first
                                password = page.locator('input[type="password"]').first
                                email.fill("demo@moviemux.test")
                                password.press_sequentially("fictional-test-only")
                                expect(email).to_have_value("demo@moviemux.test")
                                expect(password).to_have_value("fictional-test-only")
                                page.get_by_role("button", name=labels[locale]["sign_in"], exact=True).click()
                                expect(page.locator(".mm-poster-card").first).to_be_visible(timeout=15000)
                                assert page.url.endswith(HOME)
                                results.append({"locale": locale, "flow": "ui-login", "passed": True})
                            except Exception as exc:
                                results.append({"locale": locale, "flow": "ui-login", "error": str(exc)})
                                page.screenshot(path=str(OUT / f"{locale}-{theme}-{width}-ui-login-failure.png"), full_page=True)
                        # Real same-origin BFF session with only synthetic credentials;
                        # each matrix context remains independent from the UI-login check.
                        response = context.request.post(ORIGIN + "/api/login",
                            headers={"Origin": ORIGIN, "Content-Type": "application/json"},
                            data={"email": "demo@moviemux.test", "password": "fictional-test-only"})
                        assert response.ok, f"Fixture BFF login: {response.status}"
                        if CAST_ONLY:
                            for suffix, path, target in (
                                ("collection", DETAIL, ".mm-own-rating"),
                                ("discover", "/movie/discover?movie=100", ".mm-summary-dialog .mm-film-cast"),
                            ):
                                response = page.goto(ORIGIN + path, wait_until="domcontentloaded")
                                assert response and response.ok
                                expect(page.locator(target).first).to_be_visible()
                                if suffix == "discover":
                                    summary = page.locator("dialog.mm-summary-dialog")
                                    expect(summary).to_be_visible()
                                    glass = summary.evaluate("""el => {
                                      const s = getComputedStyle(el), backdrop = getComputedStyle(el, '::backdrop');
                                      return { surface: s.backgroundColor, filter: s.backdropFilter, opacity:s.opacity, scrim:backdrop.backgroundColor };
                                    }""")
                                    assert glass["filter"].startswith("blur(24px)") and glass["opacity"] == "1", glass
                                    assert glass["surface"].startswith("rgba(") and 0.70 < float(glass["surface"].rsplit(",",1)[1].strip(" )")) < 0.82, glass
                                    assert glass["scrim"].startswith("rgba(") and float(glass["scrim"].rsplit(",",1)[1].strip(" )")) < 0.5, glass
                                    screenshot(page, locale, theme, width, "cast-discover-glass")
                                cast = page.locator(".mm-film-cast").first
                                expect(cast.locator(".mm-cast-preview-grid figure")).to_have_count(6)
                                expect(cast.get_by_text("Pessoa fictícia 1", exact=True)).to_be_visible()
                                expect(cast.locator(".mm-person-silhouette").first).to_be_visible()
                                cast.scroll_into_view_if_needed()
                                assert cast.evaluate("el => el.scrollWidth <= el.clientWidth + 2")
                                screenshot(page, locale, theme, width, "cast-" + suffix + "-preview")
                                cast.screenshot(path=str(OUT / f"{locale}-{theme}-{width}-cast-{suffix}-section.png"), animations="disabled")
                                cast.locator(".mm-cast-full").click()
                                dialog = page.locator(".mm-cast-dialog")
                                expect(dialog).to_be_visible()
                                expect(dialog.locator(".mm-cast-heading").first).to_be_visible()
                                expect(dialog.locator(".mm-people-grid").first.locator("figure")).to_have_count(18)
                                fallback = dialog.locator(".mm-person-silhouette").first
                                expect(fallback.locator(".mm-person-portrait-icon svg")).to_be_visible()
                                glass = dialog.evaluate("""el => ({surface:getComputedStyle(el).backgroundColor,filter:getComputedStyle(el).backdropFilter,opacity:getComputedStyle(el).opacity})""")
                                assert glass["filter"].startswith("blur(24px)") and glass["opacity"] == "1", glass
                                assert glass["surface"].startswith("rgba(") and 0.70 < float(glass["surface"].rsplit(",",1)[1].strip(" )")) < 0.82, glass
                                page.wait_for_function("""() => {
                                    const grid = document.querySelector('.mm-cast-dialog .mm-people-grid');
                                    return grid && getComputedStyle(grid.parentElement).opacity === '1' &&
                                      grid.querySelector('figcaption strong')?.textContent === 'Pessoa fictícia 1';
                                }""")
                                screenshot(page, locale, theme, width, "cast-" + suffix + "-glass")
                                dialog.locator(".mm-crew summary").click()
                                expect(dialog.get_by_text("Equipe fictícia 1", exact=True)).to_be_visible()
                                expect(dialog.locator(".mm-crew .mm-person-portrait-icon").first).to_be_visible()
                                dialog.locator(".mm-crew .mm-person-portrait-icon").first.scroll_into_view_if_needed()
                                screenshot(page, locale, theme, width, "cast-" + suffix + "-full")
                                results.append({"locale": locale, "theme": theme, "width": width, "flow": "cast-" + suffix, "passed": True})
                            index = 1 + (0 if locale == "pt-BR" else 6) + (0 if theme == "dark" else 3) + WIDTHS.index(width)
                            entry = f"00000000-0000-4000-8000-{100 + index:012d}"
                            response = page.goto(ORIGIN + HOME + "/films/" + entry, wait_until="domcontentloaded")
                            assert response and response.ok
                            reveal = page.locator(".mm-manual-reveal")
                            expect(reveal).to_be_visible()
                            expect(page.locator(".mm-rating-table")).to_have_count(0)
                            reveal.scroll_into_view_if_needed()
                            screenshot(page, locale, theme, width, "reveal-hidden")
                            reveal.locator(".mm-reveal-action").click()
                            confirm = page.get_by_role("button",name=("Revelar notas para todos" if locale == "pt-BR" else "Reveal ratings to everyone"),exact=True).last
                            expect(confirm).to_be_visible()
                            screenshot(page, locale, theme, width, "reveal-confirm")
                            confirm.click()
                            expect(reveal).not_to_be_visible()
                            expect(page.locator(".mm-rating-table tbody tr")).to_have_count(3)
                            page.locator(".mm-rating-table").scroll_into_view_if_needed()
                            screenshot(page, locale, theme, width, "reveal-confirmed")
                            results.append({"locale":locale,"theme":theme,"width":width,"flow":"manual-round-reveal","passed":True})
                            if width in (390,1440):
                                open_page(page, HOME + "/settings", "#collection-name")
                                members_tab = page.locator(".mm-settings-tabs button[aria-controls=collection-settings-members]")
                                members_tab.click()
                                expect(members_tab).to_have_attribute("aria-pressed", "true")
                                roster = page.locator(".mm-member-roster")
                                expect(roster).to_be_visible()
                                roster.locator("button[aria-expanded]").click()
                                expect(roster.get_by_role("heading",name="Marina",exact=True)).to_be_visible()
                                roster.locator(".mm-roster-members li button").click()
                                group = roster.locator(".mm-roster-permission-group").filter(has_text=("Revelação de notas" if locale == "pt-BR" else "Reveal ratings"))
                                expect(group.locator("input")).to_have_count(2)
                                own, any_film = group.locator("input").first, group.locator("input").last
                                expect(own).to_be_checked()
                                expect(any_film).not_to_be_checked()
                                own.uncheck()
                                any_film.check()
                                expect(own).not_to_be_checked()
                                expect(any_film).to_be_checked()
                                group.scroll_into_view_if_needed()
                                screenshot(page, locale, theme, width, "reveal-permissions")
                                results.append({"locale":locale,"theme":theme,"width":width,"flow":"independent-reveal-permissions","passed":True})
                            continue
                        open_page(page, HOME, ".mm-poster-card")
                        if theme == "dark" and width == 1440:
                            try:
                                exercise_flow(page, locale)
                                exercise_toolbars(page, locale)
                                exercise_fab_permissions(page, locale)
                            except Exception as exc:
                                results.append({"locale": locale, "theme": theme, "width": width, "flow": "preferred/search/detail/rating/back/settings/add", "error": str(exc)})
                                page.screenshot(path=str(OUT / f"{locale}-{theme}-{width}-flow-failure.png"), full_page=True)
                        for name, path, target in (SCREEN_TARGETS if width != 320 else [SCREEN_TARGETS[1]]):
                            try:
                                open_page(page, path, target)
                                screenshot(page, locale, theme, width, name)
                                if name in ("directory", "home", "discover-reference", "watchlist-detail") and width in (390, 1440):
                                    toolbar = page.locator(".mm-browse-toolbar")
                                    toolbar.screenshot(path=str(OUT / f"{locale}-{theme}-{width}-{name}-toolbar.png"), animations="disabled")
                                if name in ("home", "discover-reference") and width in (390, 1440):
                                    search = page.locator("#collection-search" if name == "home" else "#discover-search")
                                    search.fill("Sol")
                                    popup = page.locator(".mm-search-suggestions-glass")
                                    expect(popup).to_be_visible()
                                    assert_glass(popup, 0.68, 0.85, require_gradient=False)
                                    expect(popup.get_by_role("option").first).to_be_visible()
                                    screenshot(page, locale, theme, width, name + "-suggestions")
                                    search.press("Escape")
                                    expect(popup).not_to_be_visible()
                                    if search.input_value():
                                        page.locator(".mm-search-clear").click()
                                    expect(search).to_have_value("")
                                if name == "add" and width in (390, 1440):
                                    search = page.locator(".mm-catalog-search")
                                    search.locator("input").fill("Sol")
                                    search.locator("button[type=submit]").click()
                                    internal = page.locator(".mm-catalog-results")
                                    provider = page.locator(".mm-tmdb-results")
                                    expect(internal.get_by_text("Sol", exact=True)).to_be_visible()
                                    expect(provider.get_by_text("Sol — uma nova aventura", exact=True)).to_be_visible()
                                    expect(provider.get_by_text("Sol", exact=True)).to_have_count(0)
                                    expect(page.locator(".mm-tmdb-results button")).to_have_count(1)
                                    expect(page.locator(".mm-catalog-search input")).to_have_count(1)
                                    screenshot(page, locale, theme, width, "add-unified-results")
                                    page.locator(".mm-entry-note-draft textarea").fill("Cinema com amigos — QA")
                                    provider.locator("button").click()
                                    receipt = provider.locator("a")
                                    expect(receipt).to_be_visible()
                                    if width <= 420:
                                        assert receipt.evaluate("el => getComputedStyle(el).whiteSpace === 'nowrap' && el.clientHeight >= 42 && el.scrollWidth <= el.clientWidth + 1 && el.clientWidth >= 60")
                                    screenshot(page, locale, theme, width, "add-unified-import-receipt")
                                    results.append({"locale": locale, "theme": theme, "width": width, "flow": "single-catalog-tmdb-search", "passed": True})
                                if name in ("film", "rounds") and width in (390, 1440):
                                    reviews = page.locator(".mm-reviews")
                                    reviews.screenshot(path=str(OUT / f"{locale}-{theme}-{width}-{name}-table.png"), animations="disabled")
                                    if name == "film":
                                        reviews.locator(".mm-select-trigger").first.click()
                                        expect(reviews.get_by_role("listbox")).to_be_visible()
                                        assert_pointer_focus(reviews.locator(".mm-select-trigger").first)
                                        overlay = reviews.get_by_role("listbox").evaluate(r"""el => {
                                          const style = getComputedStyle(el);
                                          const rgba = color => color.match(/[\d.]+/g).map(Number);
                                          const bg = rgba(style.backgroundColor), text = rgba(style.color), alpha = bg[3] ?? 1;
                                          const lum = rgb => rgb.slice(0,3).map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
                                              .reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
                                          const ratio = b => {const a=lum(text), l=lum(b);return (Math.max(a,l)+.05)/(Math.min(a,l)+.05)};
                                          const contrast = Math.min(...[0,255].map(base=>ratio(bg.slice(0,3).map(x=>x*alpha+base*(1-alpha)))));
                                          const rect = el.getBoundingClientRect();
                                          const supported = CSS.supports('backdrop-filter', 'blur(1px)') || CSS.supports('-webkit-backdrop-filter', 'blur(1px)');
                                          return {alpha, contrast, supported, blur: style.backdropFilter, webkit: style.getPropertyValue('-webkit-backdrop-filter'),
                                              opacity: style.opacity, left:rect.left, right:rect.right, viewport:innerWidth};
                                        }""")
                                        assert 0.70 < overlay["alpha"] < 0.95 and overlay["opacity"] == "1", overlay
                                        if overlay["supported"]:
                                            assert "blur(" in overlay["blur"] + overlay["webkit"], overlay
                                        assert overlay["contrast"] >= 4.5 and overlay["left"] >= -2 and overlay["right"] <= overlay["viewport"] + 2, overlay
                                        reviews.screenshot(path=str(OUT / f"{locale}-{theme}-{width}-{name}-table-sort.png"), animations="disabled")
                                        reviews.locator(".mm-select-trigger").first.press("Escape")
                                        expect(reviews.get_by_role("listbox")).not_to_be_visible()
                                if name == "film" and width in (390,1440):
                                    note = page.locator(".mm-entry-description")
                                    expect(note).to_be_visible()
                                    note.locator("header button").click()
                                    textarea = note.locator("textarea")
                                    textarea.fill("Cinema com amigos — QA")
                                    screenshot(page, locale, theme, width, "film-entry-note-edit")
                                    note.locator("button[type=submit]").click()
                                    expect(note.locator(".mm-entry-description-text")).to_have_text("Cinema com amigos — QA")
                                    screenshot(page, locale, theme, width, "film-entry-note-saved")
                                    note.locator("header button").click()
                                    note.locator("textarea").fill("")
                                    note.locator("button[type=submit]").click()
                                    expect(note.locator(".mm-entry-description-empty")).to_be_visible()
                                    results.append({"locale":locale,"theme":theme,"width":width,"flow":"entry-note-edit-clear","passed":True})
                                if name in ("profile", "admin"):
                                    capture_account_tabs(page, locale, theme, width, name)
                                if name == "home" and width == 390:
                                    page.locator(".mm-mobile-menu").click()
                                    expect(page.locator(".mm-sidebar.is-open")).to_be_visible()
                                    expect(page.locator(".mm-sidebar .mm-brand .mm-accent")).to_have_text("Mux")
                                    expect(page.locator(".mm-sidebar .mm-nav-link svg").first).to_be_visible()
                                    screenshot(page, locale, theme, width, "mobile-navigation")
                                    page.locator(".mm-sidebar-close").click()
                                    expect(page.locator(".mm-sidebar.is-open")).not_to_be_visible()
                                if name == "home":
                                    actions = page.locator(".mm-collection-actions")
                                    recent = page.locator(".mm-recent-strip")
                                    expect(recent.locator(".mm-poster-card").first).to_be_visible()
                                    if width <= 600:
                                        sizes = actions.evaluate("""el => Array.from(el.querySelectorAll('a,button')).map(a => ({ y:a.getBoundingClientRect().y, height:a.getBoundingClientRect().height, width:a.getBoundingClientRect().width, whiteSpace:getComputedStyle(a).whiteSpace, scroll:a.scrollWidth, client:a.clientWidth }))""")
                                        assert len(sizes) == 3 and max(x["y"] for x in sizes)-min(x["y"] for x in sizes) < 2, sizes
                                        assert all(x["height"] >= 44 and x["width"] >= 44 and x["whiteSpace"] == "nowrap" and x["scroll"] <= x["client"]+1 for x in sizes), sizes
                                        density = page.locator(".mm-density-toggle")
                                        assert density.evaluate("el => el.offsetHeight >= 44 && el.scrollWidth <= el.clientWidth+1 && getComputedStyle(el).whiteSpace === 'nowrap'")
                                        expect(density).to_have_attribute("aria-pressed","false")
                                        density.click()
                                        expect(density).to_have_attribute("aria-pressed","true")
                                        density.click()
                                        expect(density).to_have_attribute("aria-pressed","false")
                                        assert recent.evaluate("el => el.scrollWidth > el.clientWidth + 1")
                                        recent.evaluate("el => el.scrollLeft = el.scrollWidth")
                                        assert recent.evaluate("el => el.scrollLeft > 0")
                                        recent.evaluate("el => el.scrollLeft = 0")
                                    else:
                                        assert recent.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
                                        expect(recent.locator(".mm-poster-card:visible")).to_have_count(5 if width >1200 else 4)
                                    screenshot(page, locale, theme, width, "home-recent-preview")
                                    page.locator(".mm-recent-more").click()
                                    expect(recent.locator(".mm-poster-card:visible")).to_have_count(10)
                                    assert recent.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
                                    if width in (320,390,1440):
                                        screenshot(page, locale, theme, width, "home-recent-expanded")
                                    page.locator(".mm-recent-more").click()
                                    results.append({"locale":locale,"theme":theme,"width":width,"flow":"recent-preview-responsive","passed":True})
                                if name in ("home","settings","film","statistics","add") and width in (390,1440):
                                    back = page.locator(".mm-contextual-back").first
                                    expect(back.locator("svg")).to_be_visible()
                                    assert back.evaluate("el => el.getBoundingClientRect().height >= 44")
                                    initial = back.evaluate("el => getComputedStyle(el).color")
                                    back.hover()
                                    page.wait_for_timeout(250)
                                    assert back.evaluate("el => getComputedStyle(el).color") != initial
                                    screenshot(page, locale, theme, width, name + "-back-hover")
                                if name == "settings" and width in (390,1440):
                                    nav = page.locator(".mm-settings-tabs button[aria-controls=collection-settings-integrations]")
                                    expect(nav).to_have_count(1)
                                    nav.click()
                                    expect(page.locator("#collection-settings-integrations .mm-integration-form")).to_be_visible()
                                    expect(page.locator("#collection-settings-integrations .mm-integrations-settings")).to_be_visible()
                                    screenshot(page, locale, theme, width, "settings-integrations-direct")
                                if name == "home" and width != 320:
                                    page.locator(".mm-poster-grid").evaluate("(grid) => grid.scrollIntoView({block: 'start', behavior: 'instant'})")
                                    screenshot(page, locale, theme, width, "home-library")
                                    exercise_fab(page, locale, theme, width)
                                print(f"  captured {name}", flush=True)
                            except Exception as exc:
                                results.append({"locale": locale, "theme": theme, "width": width, "page": name, "error": str(exc)})
                                page.screenshot(path=str(OUT / f"{locale}-{theme}-{width}-{name}-failure.png"), full_page=True)
                    except Exception as exc:
                        results.append({"locale": locale, "theme": theme, "width": width, "error": str(exc)})
                        page.screenshot(path=str(OUT / f"{locale}-{theme}-{width}-failure.png"), full_page=True)
                    finally:
                        if len(errors) > start_errors:
                            results.append({"locale": locale, "theme": theme, "width": width, "console_errors": errors[start_errors:]})
                        if http_failures:
                            results.append({"locale": locale, "theme": theme, "width": width, "http_failures": http_failures})
                        context.close()
        browser.close()
finally:
    for proc in processes:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
    for log in logs:
        log.close()
    (OUT / "report.json").write_text(json.dumps({"results": results, "blocked_origins": sorted(blocked), "errors": errors}, ensure_ascii=False, indent=2))
    failures = [r for r in results if "error" in r or "console_errors" in r]
    if failures:
        raise SystemExit(f"{len(failures)} QA failures; inspect evidence and report.json.")
