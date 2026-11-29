import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
const read = (p: string) => readFileSync(p, 'utf8');
test('decorative glass has stronger real alpha, ambient gradients and separated opaque popup treatment', () => {
  const modern = read('src/core/ui/modern-surface.css');
  const alphas = [...modern.matchAll(/--mm-glass: rgba\([^,]+,[^,]+,[^,]+, (0\.\d+)\)/g)].map((m) =>
    Number(m[1]),
  );
  expect(alphas).toHaveLength(2);
  expect(alphas.every((value) => value >= 0.4 && value < 0.65)).toBe(true);
  expect(modern).toContain('--mm-ambient-violet');
  expect(modern).toContain('.mm-glass-panel::before');
  expect(modern).toContain('var(--mm-glass-fallback)');
  expect(modern).toContain('backdrop-filter: blur(18px)');
  expect(modern).toContain('--mm-overlay-bg: #202c3d');
  expect(modern).toContain('--mm-overlay-bg: #f6f8fb');
});
