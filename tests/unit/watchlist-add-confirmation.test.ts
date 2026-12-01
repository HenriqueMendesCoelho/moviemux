import { beforeEach, expect, test, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { reactive } from 'vue';
import { mount } from '@vue/test-utils';
import type { WatchlistType } from 'src/core/types/movie-watchlist/WatchlistType';
import { useMovieWatchlistStore } from 'src/modules/movie-watchlist/stores/MovieWatchlistStore';
import MovieDiscoverMenuWatchlist from 'src/modules/movie-discover/components/MovieDiscoverMenuWatchlist.vue';
const mocks = vi.hoisted(() => ({
  user: { user: { id: 'owner', generation: 'first', isLoged: true } },
  listWatchlists: vi.fn(),
  addMovieToWatchlist: vi.fn(),
  showError: vi.fn(),
}));
vi.mock('src/core/stores/UserStore', () => ({ useUserStore: () => mocks.user }));
vi.mock('src/modules/movie-watchlist/services/MovieWatchlistService', () => ({ default: mocks }));
vi.mock('src/core/utils/NotificationUtils', () => ({ showError: mocks.showError }));
const movie = {
  tmdb_id: 12,
  title: 'Film',
  title_english: 'Film',
  url_image: '',
  release_date: new Date(),
};
const list = (member = false): WatchlistType => ({
  id: 'target',
  name: 'List',
  user: { id: 'owner', name: 'Owner' },
  shareable: false,
  created_at: new Date(),
  updated_at: new Date(),
  movies_wishlists: member ? [movie] : [],
});
function pending<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((yes) => (resolve = yes));
  return { promise, resolve };
}
beforeEach(() => {
  vi.clearAllMocks();
  setActivePinia(createPinia());
  mocks.user = reactive({ user: { id: 'owner', generation: 'first', isLoged: true } });
  mocks.listWatchlists.mockResolvedValue([list()]);
});
test('confirmed membership replaces stale GET and denies duplicate selection', async () => {
  const store = useMovieWatchlistStore();
  await store.getWatchlists();
  const stale = pending<WatchlistType[]>();
  mocks.listWatchlists.mockReturnValueOnce(stale.promise);
  const reading = store.getWatchlists();
  const write = pending<WatchlistType>();
  mocks.addMovieToWatchlist.mockReturnValueOnce(write.promise);
  const first = store.addMovie('target', 12);
  expect(store.pendingMembership.target).toBe(true);
  expect(await store.addMovie('target', 12)).toBe(false);
  write.resolve(list(true));
  expect(await first).toBe(true);
  stale.resolve([list()]);
  expect(await reading).toBe(false);
  expect(store.watchlists[0]!.movies_wishlists).toEqual([movie]);
  expect(await store.addMovie('target', 12)).toBe(false);
  expect(mocks.addMovieToWatchlist).toHaveBeenCalledTimes(1);
});
test('wrong receipt is not confirmed, read-only reconciliation and no retry', async () => {
  const store = useMovieWatchlistStore();
  await store.getWatchlists();
  mocks.addMovieToWatchlist.mockResolvedValueOnce({ ...list(true), id: 'wrong' });
  await expect(store.addMovie('target', 12)).rejects.toThrow('Unconfirmed');
  expect(store.watchlists[0]!.movies_wishlists).toHaveLength(0);
  expect(mocks.listWatchlists).toHaveBeenCalledTimes(2);
  expect(mocks.addMovieToWatchlist).toHaveBeenCalledTimes(1);
});
test('new session ignores stale completion and clears pending membership', async () => {
  const store = useMovieWatchlistStore();
  await store.getWatchlists();
  const write = pending<WatchlistType>();
  mocks.addMovieToWatchlist.mockReturnValueOnce(write.promise);
  const first = store.addMovie('target', 12);
  mocks.user.user.generation = 'second';
  await store.getWatchlists();
  write.resolve(list(true));
  expect(await first).toBe(false);
  expect(store.watchlists[0]!.movies_wishlists).toHaveLength(0);
  expect(store.pendingMembership.target).toBeUndefined();
});
test('picker distinguishes pending from confirmed and never marks all disabled as added', async () => {
  const w = mount(MovieDiscoverMenuWatchlist, {
    props: { movie: 12, watchlists: [list()], disabled: true, pendingMembership: { target: true } },
  });
  expect(w.get('button').text()).toContain('Salvando');
  expect(w.get('button').text()).not.toContain('✓');
  await w.setProps({ watchlists: [list(true)], disabled: false, pendingMembership: {} });
  expect(w.get('button').attributes('disabled')).toBeDefined();
  expect(w.get('button').text()).toContain('✓ Filme já adicionado');
  w.unmount();
});
