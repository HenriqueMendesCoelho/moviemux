import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
test('overlay fallback tokens remain opaque in both themes and separate from decoration', () => {
  const css = read('src/core/ui/modern-surface.css');
  expect([...css.matchAll(/--mm-overlay-bg:\s*(#[0-9a-f]{6});/g)].map((m) => m[1])).toEqual([
    '#202c3d',
    '#f6f8fb',
  ]);
  expect(css).toContain('--mm-glass: rgba(');
  expect(css).toContain('.mm-topbar::before');
});
test('interactive overlays share dense physical glass and opaque accessible fallback', () => {
  const css = read('src/core/ui/modern-surface.css');
  expect(css).toContain('--mm-popup-glass: rgba(');
  expect(css).toContain('--mm-popup-strong-glass: rgba(');
  expect(css).toMatch(/\.mm-popup-surface\s*\{[^}]*background: var\(--mm-overlay-bg\)/);
  expect(css).toMatch(
    /\.mm-popup-surface\s*\{[^}]*background: var\(--mm-popup-glass\)[^}]*--mm-popup-filter: blur\(20px\)/,
  );
  expect(css).toContain('prefers-reduced-transparency: reduce');
  expect(css).toContain('background: Canvas');
  for (const file of [
    'src/core/components/BaseSelect.vue',
    'src/core/components/BaseMultiSelect.vue',
    'src/core/components/BaseContextMenu.vue',
    'src/core/components/BasePopupDisclosure.vue',
    'src/core/components/BaseTooltip.vue',
    'src/modules/ranking/components/CollectionPosterCard.vue',
    'src/modules/movie-watchlist/components/MovieWatchlistTooltipInfo.vue',
    'src/modules/movie-home/components/MovieHomeGridMovies.vue',
    'src/modules/movie/components/MovieTableNotes.vue',
    'src/modules/login/components/LoginDialog.vue',
    'src/core/layout/AppFeedback.vue',
  ])
    expect(read(file)).toContain('mm-popup-surface');
  expect(read('src/core/components/BaseModal.vue')).toContain('glass: true');
  expect(read('src/core/components/BaseConfirmDialog.vue')).toContain('strong');
});
test('search suggestion dropdown uses isolated translucent surface with readable fallback', () => {
  const css = read('src/core/ui/modern-surface.css');
  expect(css).toMatch(
    /\.mm-search-suggestions-glass::before\s*\{[^}]*background: var\(--mm-overlay-bg\)/,
  );
  expect(css).toMatch(
    /\.mm-search-suggestions-glass::before\s*\{[^}]*background: var\(--mm-glass-raised\)[^}]*backdrop-filter: blur\(24px\)/,
  );
  expect(css).toMatch(/\.mm-search-suggestions-glass::before\s*\{[^}]*background: Canvas/);
  for (const path of [
    'src/modules/ranking/views/CollectionHomeView.vue',
    'src/modules/movie-discover/views/MovieDiscoverView.vue',
  ]) {
    const view = read(path);
    expect(view).toContain('class="mm-search-suggestions-glass"');
    expect(view).toContain('role="listbox"');
    expect(view).toContain('@keydown.esc');
  }
});
