import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h, reactive } from 'vue';
import { readFileSync } from 'node:fs';
import {
  readFilmCardDensity,
  writeFilmCardDensity,
  useFilmCardDensity,
} from '~/core/composables/useFilmCardDensity';
import FilmCardDensityToggle from '~/core/components/FilmCardDensityToggle.vue';
const state = reactive({ user: { id: 'fixture-a', isLoged: true } });
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => state }));
const Harness = defineComponent({
  setup() {
    const density = useFilmCardDensity();
    return () =>
      h(FilmCardDensityToggle, {
        modelValue: density.value,
        'onUpdate:modelValue': (v) => {
          density.value = v;
        },
      });
  },
});
beforeEach(() => {
  localStorage.clear();
  state.user = { id: 'fixture-a', isLoged: true };
});
afterEach(() => localStorage.clear());
test('restores and migrates prior valid collection density without changing collection sort', () => {
  localStorage.setItem(
    'moviemux:collection-view:fixture-a:rank-a',
    JSON.stringify({ density: 'compact', sort: 'TITLE_DESC' }),
  );
  expect(readFilmCardDensity(localStorage, 'fixture-a', 'rank-a')).toBe('compact');
  expect(readFilmCardDensity(localStorage, 'fixture-a')).toBe('compact');
  expect(JSON.parse(localStorage.getItem('moviemux:collection-view:fixture-a:rank-a')!)).toEqual({
    density: 'compact',
    sort: 'TITLE_DESC',
  });
  expect(readFilmCardDensity(localStorage, 'fixture-b')).toBe('comfortable');
});
test('global choice wins, invalid and unavailable storage fail to local default', () => {
  writeFilmCardDensity(localStorage, 'fixture-a', 'comfortable');
  localStorage.setItem('moviemux:collection-view:fixture-a:rank-a', '{"density":"compact"}');
  expect(readFilmCardDensity(localStorage, 'fixture-a', 'rank-a')).toBe('comfortable');
  localStorage.setItem('moviemux:film-card-density:fixture-a', 'malformed');
  expect(readFilmCardDensity(localStorage, 'fixture-a')).toBe('comfortable');
  const broken = {
    getItem() {
      throw new Error('unavailable');
    },
    setItem() {
      throw new Error('unavailable');
    },
  };
  expect(readFilmCardDensity(broken, 'fixture-a')).toBe('comfortable');
  expect(() => writeFilmCardDensity(broken, 'fixture-a', 'compact')).not.toThrow();
});
test('shared toggle synchronizes mounted routes, reload and account change', async () => {
  const a = mount(Harness),
    b = mount(Harness);
  try {
    expect(a.get('button').attributes('aria-pressed')).toBe('false');
    await a.get('button').trigger('click');
    expect(a.get('button').attributes('aria-pressed')).toBe('true');
    expect(b.get('button').attributes('aria-pressed')).toBe('true');
    expect(localStorage.getItem('moviemux:film-card-density:fixture-a')).toBe('compact');
    a.unmount();
    const c = mount(Harness);
    try {
      await c.vm.$nextTick();
      expect(c.get('button').attributes('aria-pressed')).toBe('true');
      state.user = { id: 'fixture-b', isLoged: true };
      await c.vm.$nextTick();
      expect(c.get('button').attributes('aria-pressed')).toBe('false');
      state.user = { id: 'fixture-a', isLoged: true };
      await c.vm.$nextTick();
      expect(c.get('button').attributes('aria-pressed')).toBe('true');
      state.user = { id: 'fixture-a', isLoged: false };
      await c.vm.$nextTick();
      expect(c.get('button').attributes('aria-pressed')).toBe('false');
    } finally {
      c.unmount();
    }
  } finally {
    b.unmount();
  }
});
test('all audited grids share one component and watchlist excludes reorder', () => {
  for (const path of [
    'src/modules/ranking/views/CollectionHomeView.vue',
    'src/modules/movie-discover/views/MovieDiscoverView.vue',
    'src/modules/movie-watchlist/views/MovieWatchlistView.vue',
    'src/modules/movie-home/components/MovieHomeGridMovies.vue',
  ]) {
    const source = readFileSync(path, 'utf8');
    expect(source).toContain('<FilmCardDensityToggle v-model="density"');
    expect(source).toContain('mm-film-grid');
  }
  const watchlist = readFileSync(
    'src/modules/movie-watchlist/views/MovieWatchlistView.vue',
    'utf8',
  );
  expect(watchlist).toContain("'mm-compact': !allowDrag && density === 'compact'");
});
