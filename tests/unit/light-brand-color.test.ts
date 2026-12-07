import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { compileStyle, parse } from 'vue/compiler-sfc';
import { describe, it, expect } from 'vitest';

describe('MovieMux theme color isolation', () => {
  it('does not compile recovery feedback into a root-level foreground override', () => {
    const filename = resolve('src/modules/ranking/components/FilmRecoveryDialog.vue');
    const { descriptor } = parse(readFileSync(filename, 'utf8'), { filename });
    const style = descriptor.styles[0]!;
    const compiled = compileStyle({ source: style.content, id: 'data-v-test', scoped: true });
    expect(compiled.errors).toHaveLength(0);
    expect(compiled.code).not.toMatch(/:root[^{}]*\{[^{}]*\bcolor\s*:/);
    expect(compiled.code).toContain('.mm-recover-confirm[data-v-test]');
    expect(compiled.code).toContain('var(--mm-success-text, #78dca0)');
  });

  it('defines separate semantic success and original cyan accent tokens', () => {
    const css = readFileSync(resolve('src/core/ui/modern-surface.css'), 'utf8');
    const base = readFileSync(resolve('src/css/app.scss'), 'utf8');
    expect(css).toContain('--mm-success-text: #78dca0');
    expect(css).toContain('--mm-success-text: #087840');
    expect(base).toContain('--mm-accent: #00f6ff');
    expect(base).toContain('--mm-link: #006c78');
  });
});
