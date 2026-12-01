import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flushPromises, shallowMount, type VueWrapper } from '@vue/test-utils';
import MovieWatchlistView from 'src/modules/movie-watchlist/views/MovieWatchlistView.vue';
import type { WatchlistType } from 'src/core/types/movie-watchlist/WatchlistType';

const mocks = vi.hoisted(() => ({
  route: { params: { id: 'test-list' } },
  user: { user: { id: 'owner', isLoged: true } },
  store: { watchlists: [] as WatchlistType[], getWatchlists: vi.fn() },
  searchWatchlistById: vi.fn(),
  updateWatchlist: vi.fn(),
}));
vi.mock('vue-router', () => ({ useRoute: () => mocks.route }));
vi.mock('src/core/stores/UserStore', () => ({ useUserStore: () => mocks.user }));
vi.mock('src/modules/movie-watchlist/stores/MovieWatchlistStore', () => ({
  useMovieWatchlistStore: () => mocks.store,
}));
vi.mock('src/modules/movie-watchlist/services/MovieWatchlistService', () => ({ default: mocks }));
vi.mock('src/core/utils/NotificationUtils', () => ({ showSuccess: vi.fn(), showError: vi.fn() }));
vi.mock('swapy', () => ({
  createSwapy: () => ({
    destroy() {},
    enable() {},
    onBeforeSwap() {},
    onSwapStart() {},
    onSwap() {},
    onSwapEnd() {},
  }),
}));
const wrappers: VueWrapper[] = [];
const list = (): WatchlistType => ({
  id: 'test-list',
  name: 'Test list',
  shareable: false,
  user: { id: 'owner', name: 'Owner' },
  created_at: new Date('2026-01-01'),
  updated_at: new Date('2026-01-01'),
  movies_wishlists: [
    {
      tmdb_id: 1,
      title: 'A Chegada',
      title_english: 'Arrival',
      url_image: '',
      release_date: new Date(),
    },
    {
      tmdb_id: 2,
      title: 'Interestelar',
      title_english: 'Interstellar',
      url_image: '',
      release_date: new Date(),
    },
  ],
});
async function setup() {
  const wrapper = shallowMount(MovieWatchlistView, {
    attachTo: document.body,
    global: {
      stubs: {
        BaseToolbarSearch: false,
        BaseContainerMain: { template: '<main><slot /></main>' },
        RouterLink: { template: '<a><slot /></a>' },
      },
    },
  });
  wrappers.push(wrapper);
  await flushPromises();
  return wrapper;
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.store.watchlists = [list()];
  mocks.store.getWatchlists.mockResolvedValue(true);
  mocks.searchWatchlistById.mockResolvedValue(list());
});
afterEach(() => {
  wrappers.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = '';
});

test('keeps label, scoped bounded suggestions, case-insensitive local filtering and the result count', async () => {
  const wrapper = await setup();
  const input = wrapper.get('input.mm-search-input');
  expect(wrapper.get('.mm-search-field').text()).toContain('Buscar nesta lista');
  expect(input.attributes('list')).toBeUndefined();
  expect(wrapper.find('datalist').exists()).toBe(false);
  expect(input.attributes('role')).toBe('combobox');
  await input.trigger('focus');
  expect(wrapper.find('[role=listbox]').exists()).toBe(false);
  await input.setValue('  ARRIVAL ');
  expect(wrapper.findAll('[role=option]').map((option) => option.text())).toEqual(['A Chegada']);
  await wrapper.get('form.mm-filter-bar').trigger('submit');
  expect(wrapper.get('.mm-result-count').text()).toBe('1 filme');
  expect(wrapper.findAllComponents({ name: 'MovieWatchlistImageCard' })).toHaveLength(1);
  expect(wrapper.getComponent({ name: 'MovieWatchlistImageCard' }).props('movie').tmdb_id).toBe(1);
  await input.setValue('unknown');
  expect(wrapper.get('.mm-result-count').text()).toBe('0 filmes');
  expect(wrapper.get('.mm-empty').text()).toBe('Nenhum filme corresponde à busca.');
  expect(mocks.updateWatchlist).not.toHaveBeenCalled();
  expect(mocks.searchWatchlistById).toHaveBeenCalledTimes(1);
});

test('100 titles stay locally filtered, suggestions cap at eight and keyboard selection closes', async () => {
  const fixture = list();
  fixture.movies_wishlists = Array.from({ length: 100 }, (_, i) => ({
    ...fixture.movies_wishlists[0]!,
    tmdb_id: i + 1,
    title: `Cinema ${i + 1}`,
    title_english: `Film ${i + 1}`,
  }));
  mocks.searchWatchlistById.mockResolvedValue(fixture);
  const w = await setup();
  const input = w.get<HTMLInputElement>('input.mm-search-input');
  await input.setValue('film');
  expect(w.findAll('[role=option]')).toHaveLength(8);
  expect(w.findAllComponents({ name: 'MovieWatchlistImageCard' })).toHaveLength(100);
  await input.trigger('keydown', { key: 'ArrowDown' });
  expect(input.attributes('aria-activedescendant')).toBe('watchlist-option-0');
  await input.trigger('keydown', { key: 'ArrowUp' });
  expect(input.attributes('aria-activedescendant')).toBe('watchlist-option-7');
  expect(w.get('#watchlist-option-7').attributes('aria-selected')).toBe('true');
  await w.get('form.mm-filter-bar').trigger('submit');
  expect(input.element.value).toBe('Cinema 8');
  expect(w.find('[role=listbox]').exists()).toBe(false);
  await input.setValue('film');
  await input.trigger('keydown', { key: 'Escape' });
  expect(w.find('[role=listbox]').exists()).toBe(false);
  expect(input.element.value).toBe('film');
  await input.trigger('focus');
  await w.get('#watchlist-option-1').trigger('click');
  expect(input.element.value).toBe('Cinema 2');
  expect(w.find('[role=listbox]').exists()).toBe(false);
  await input.setValue('film');
  await input.trigger('blur');
  expect(w.find('[role=listbox]').exists()).toBe(false);
  expect(mocks.updateWatchlist).not.toHaveBeenCalled();
});
test('clearing restores every movie and puts keyboard focus back in the same search field', async () => {
  const wrapper = await setup();
  const input = wrapper.get<HTMLInputElement>('input.mm-search-input');
  await input.setValue('chegada');
  const clear = wrapper.get<HTMLButtonElement>('button[aria-label="Limpar busca"]');
  clear.element.focus();
  await clear.trigger('click');
  await flushPromises();
  expect(input.element.value).toBe('');
  expect(document.activeElement).toBe(input.element);
  expect(wrapper.get('.mm-result-count').text()).toBe('2 filmes');
  expect(wrapper.find('button[aria-label="Limpar busca"]').exists()).toBe(false);
  expect(mocks.store.watchlists[0]!.movies_wishlists.map((movie) => movie.tmdb_id)).toEqual([1, 2]);
  expect(mocks.updateWatchlist).not.toHaveBeenCalled();
});

test('retains disabled state while saving and keeps the field out of reorder mode', async () => {
  const wrapper = await setup();
  let finish!: (value: WatchlistType) => void;
  mocks.updateWatchlist.mockReturnValue(
    new Promise<WatchlistType>((resolve) => {
      finish = resolve;
    }),
  );
  await wrapper.get('input[type="checkbox"]').setValue(true);
  expect(wrapper.get('input.mm-search-input').attributes('disabled')).toBeDefined();
  finish({ ...list(), shareable: true });
  await flushPromises();
  expect(wrapper.get('input.mm-search-input').attributes('disabled')).toBeUndefined();
  const reorder = wrapper.findAll('button').find((button) => button.text() === 'Reordenar')!;
  await reorder.trigger('click');
  await flushPromises();
  expect(wrapper.find('.mm-filter-bar').exists()).toBe(false);
  const cancel = wrapper.findAll('button').find((button) => button.text() === 'Cancelar')!;
  await cancel.trigger('click');
  expect(wrapper.find('input.mm-search-input').exists()).toBe(true);
});

test('shared toolbar input reset and composite focus boundary are canonical', () => {
  const css = readFileSync('src/core/ui/filter-toolbar.css', 'utf8');
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  const rules = Array.from(sheet.cssRules) as CSSStyleRule[];
  const input = rules.find(
    (rule) =>
      rule.selectorText ===
      '.mm-browse-toolbar .mm-toolbar-search-control input.mm-toolbar-search-input',
  )!;
  expect(input).toBeDefined();
  expect(input.style.border).toBe('0px');
  expect(input.style.background).toBe('transparent');
  expect(input.style.borderRadius).toBe('0px');
  expect(input.style.minWidth).toBe('0');
  expect(input.style.boxShadow).toBe('none');
  expect(
    rules.some((rule) => rule.selectorText === '.mm-toolbar-search-control:focus-within'),
  ).toBe(true);
});
