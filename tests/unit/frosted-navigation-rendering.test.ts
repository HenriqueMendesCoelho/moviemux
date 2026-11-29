import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

const stylesheet = readFileSync('src/core/ui/modern-surface.css', 'utf8');
test('frosted navigation is a background layer; sidebar and topbar foreground are not filtered', () => {
  const sidebar = stylesheet.match(
    /\.mm-sidebar,\s*:root\[data-theme='light'\] \.mm-sidebar\s*\{([^}]+)\}/,
  )?.[1];
  const topbar = stylesheet.match(
    /\.mm-topbar,\s*:root\[data-theme='light'\] \.mm-topbar\s*\{([^}]+)\}/,
  )?.[1];
  const background = stylesheet.match(/\.mm-topbar::before\s*\{([^}]+)\}/)?.[1];
  const sidebarBackground = stylesheet.match(/\.mm-sidebar::before\s*\{([^}]+)\}/)?.[1];
  expect(sidebar).toContain('isolation: isolate');
  expect(sidebarBackground).toContain('var(--mm-glass)');
  expect(sidebarBackground).toContain('pointer-events: none');
  expect(sidebarBackground).toMatch(/-webkit-backdrop-filter:[^;]+;\s*backdrop-filter:[^;]+;/);
  expect(sidebar).not.toContain('backdrop-filter');
  expect(topbar).toContain('isolation: isolate');
  expect(topbar).not.toContain('backdrop-filter');
  expect(background).toContain('pointer-events: none');
  expect(background).toContain('var(--mm-glass)');
  expect(background).toMatch(/-webkit-backdrop-filter:[^;]+;\s*backdrop-filter:[^;]+;/);
  expect(stylesheet).toContain('forced-colors: active');
});
