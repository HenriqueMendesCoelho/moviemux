import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const read = (p: string) => readFileSync(p, 'utf8');
const css = read('src/core/ui/tailwind.css');
test('matching Tailwind v4 toolchain uses official Vite integration, no Preflight or broad scanning', () => {
  const manifest = JSON.parse(read('package.json'));
  expect(manifest.devDependencies.tailwindcss).toBe('4.3.5');
  expect(manifest.devDependencies['@tailwindcss/vite']).toBe('4.3.5');
  expect(read('nuxt.config.ts')).toContain('plugins: [tailwindcss()]');
  expect(css).toContain('tailwindcss/theme.css');
  expect(css).toContain('tailwindcss/utilities.css');
  expect(css).not.toContain('tailwindcss/preflight.css');
  expect(css).toContain('prefix(tw)');
  expect(css).toContain('source(none)');
  expect(css).toContain("@source '../../'");
});
test('semantic tokens map runtime values and utilities perform real shared styling', () => {
  expect(css).toContain('@theme inline');
  for (const token of ['mm-glass', 'mm-text', 'mm-border', 'mm-link']) {
    expect(css).toContain('--color-' + token + ': var(--' + token + ')');
  }
  expect(css).toContain('--color-mm-overlay: var(--mm-overlay-bg)');
  expect(read('src/core/components/BaseContainerMain.vue')).toContain('tw:max-w-[1600px]');
  expect(read('src/core/layout/app-with-nav/AppLayout.vue')).toContain('tw:min-h-dvh');
  expect(read('src/core/ui/filter-toolbar.css')).toContain('@apply tw:grid tw:items-end');
  expect(read('src/core/ui/data-surface.css')).toContain('@apply tw:bg-mm-raised tw:text-mm-muted');
  expect(read('src/modules/ranking/components/CollectionFloatingActions.vue')).toContain(
    'tw:rounded-mm-panel',
  );
});
