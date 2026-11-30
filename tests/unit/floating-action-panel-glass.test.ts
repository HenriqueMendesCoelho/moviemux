import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const source = readFileSync('src/modules/ranking/components/CollectionFloatingActions.vue', 'utf8');
test('FAB panel uses foreground-safe glass with opaque fallback and constrained scrolling', () => {
  expect(source).toContain('mm-fab-panel tw:relative tw:isolate');
  expect(source).toContain('mm-fab-panel-scroll tw:grid');
  const layer = source.match(/\.mm-fab-panel::before\s*\{([^}]+)\}/)?.[1];
  expect(layer).toContain('pointer-events: none');
  expect(layer).toContain('var(--mm-overlay-bg)');
  expect(source).toMatch(
    /@supports[\s\S]*\.mm-fab-panel::before[\s\S]*var\(--mm-glass-raised\)[\s\S]*backdrop-filter: blur\(24px\)/,
  );
  expect(source).toMatch(/@media \(forced-colors: active\)[\s\S]*background: Canvas/);
  expect(source).toContain('max-height: calc(100dvh');
  expect(source).toContain('color: var(--mm-text)');
});
