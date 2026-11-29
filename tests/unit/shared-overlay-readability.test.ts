import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const read = (path: string) => readFileSync(path, 'utf8');
test('overlay tokens are opaque in both themes and separate from decoration', () => {
  const css = read('src/core/ui/modern-surface.css');
  expect([...css.matchAll(/--mm-overlay-bg:\s*(#[0-9a-f]{6});/g)].map((m) => m[1])).toEqual([
    '#202c3d',
    '#f6f8fb',
  ]);
  expect(css).toContain('--mm-glass: rgba(');
  expect(css).toContain('.mm-topbar::before');
});
test('interactive overlay backgrounds share the readable token, rather than backdrop-dependent text', () => {
  for (const file of [
    'src/core/components/BaseSelect.vue',
    'src/core/components/BaseMultiSelect.vue',
    'src/core/components/BaseContextMenu.vue',
    'src/core/components/BaseModal.vue',
    'src/modules/ranking/components/CollectionPosterCard.vue',
    'src/modules/ranking/views/CollectionHomeView.vue',
    'src/modules/movie-discover/views/MovieDiscoverView.vue',
  ]) {
    expect(read(file)).toContain('background: var(--mm-overlay-bg,');
  }
});
