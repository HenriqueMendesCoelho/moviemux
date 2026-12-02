import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { reactive } from 'vue';
import WatchlistCollectionIntersection from '~/modules/movie-watchlist/components/WatchlistCollectionIntersection.vue';
const mocks = vi.hoisted(() => ({ directory: vi.fn(), list: vi.fn(), remove: vi.fn() }));
vi.mock('~/modules/ranking/services/RankingService', () => ({
  default: { list: mocks.directory },
}));
vi.mock('~/modules/movie-watchlist/services/WatchlistIntersectionService', () => ({
  default: { list: mocks.list, remove: mocks.remove },
}));
const account = reactive({ user: { id: 'owner', isLoged: true, generation: 'one' } });
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => account }));
const wishlist = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Watchlist',
  shareable: false,
  created_at: new Date(),
  updated_at: new Date(),
  user: { id: 'owner', name: 'Owner' },
  movies_wishlists: [1, 2, 3].map((tmdb_id) => ({
    tmdb_id,
    title: `Film ${tmdb_id}`,
    title_english: '',
    url_image: '',
    release_date: new Date(),
  })),
};
const collection = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const refresh = vi.fn();
let wrapper: ReturnType<typeof mount>;
beforeEach(() => {
  vi.resetAllMocks();
  refresh.mockResolvedValue(true);
  account.user = { id: 'owner', isLoged: true, generation: 'one' };
  mocks.directory.mockResolvedValue({
    items: [
      { ranking_id: collection, name: 'Archived', capabilities: ['READ'], archived: true },
      { ranking_id: 'none', name: 'Unavailable', capabilities: [] },
    ],
    next_cursor: null,
  });
  mocks.list.mockResolvedValue({ items: [{ tmdb_id: 1 }, { tmdb_id: 3 }], next_cursor: null });
  mocks.remove.mockResolvedValue({ removed_tmdb_ids: [1], removed_count: 1 });
});
afterEach(() => wrapper?.unmount());
async function setup() {
  wrapper = mount(WatchlistCollectionIntersection, {
    props: { wishlist, refresh },
    global: {
      stubs: {
        BaseModal: { props: ['modelValue'], template: '<div v-if="modelValue"><slot /></div>' },
      },
    },
  });
  await wrapper.get('.mm-intersection-trigger').trigger('click');
  await flushPromises();
}
async function select() {
  await wrapper.get('[role="combobox"]').trigger('click');
  await flushPromises();
  await wrapper.findAll('[role="option"]')[1]!.trigger('click');
  await flushPromises();
}
test('requires owner refresh, shows readable archived collection, confirms exact selected IDs', async () => {
  await setup();
  expect(refresh).toHaveBeenCalledTimes(1);
  expect(wrapper.find('select').exists()).toBe(false);
  await wrapper.get('[role="combobox"]').trigger('click');
  await flushPromises();
  expect(wrapper.findAll('[role="option"]')).toHaveLength(2);
  await wrapper.get('[role="combobox"]').trigger('click');
  await select();
  expect(wrapper.findAll('input[type=checkbox]')).toHaveLength(2);
  expect(wrapper.text()).not.toContain('Film 2');
  expect(wrapper.findAll('.mm-intersection-poster')).toHaveLength(2);
  await wrapper.get('input[type=checkbox]').setValue(true);
  expect(wrapper.findAll('.mm-intersection-picked')).toHaveLength(1);
  await wrapper.get('.mm-intersection-review').trigger('click');
  expect(mocks.remove).not.toHaveBeenCalled();
  expect(wrapper.get('.mm-intersection-confirm').text()).toContain('Watchlist');
  await wrapper.get('.mm-intersection-remove').trigger('click');
  await flushPromises();
  expect(mocks.remove).toHaveBeenCalledWith(collection, wishlist.id, [1]);
  expect(refresh).toHaveBeenCalledTimes(2);
  expect(wrapper.find('.mm-intersection-dialog').exists()).toBe(false);
});
test('stale failure clears selected data, requires re-review before retry', async () => {
  mocks.remove.mockRejectedValue({ response: { status: 409 } });
  await setup();
  await select();
  await wrapper.get('input[type=checkbox]').setValue(true);
  await wrapper.get('.mm-intersection-review').trigger('click');
  await wrapper.get('.mm-intersection-remove').trigger('click');
  await flushPromises();
  expect(wrapper.find('.mm-intersection-remove').exists()).toBe(false);
  expect(wrapper.findAll('input[type=checkbox]')).toHaveLength(0);
  await wrapper.get('.mm-intersection-refresh').trigger('click');
  await flushPromises();
  expect(wrapper.findAll('input:checked')).toHaveLength(0);
  expect(mocks.remove).toHaveBeenCalledTimes(1);
});
test('generation change clears review and prevents write', async () => {
  await setup();
  await select();
  await wrapper.get('input[type=checkbox]').setValue(true);
  await wrapper.get('.mm-intersection-review').trigger('click');
  account.user.generation = 'two';
  await flushPromises();
  expect(wrapper.find('.mm-intersection-dialog').exists()).toBe(false);
  expect(mocks.remove).not.toHaveBeenCalled();
});
