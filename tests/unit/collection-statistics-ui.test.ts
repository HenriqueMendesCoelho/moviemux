import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { reactive } from 'vue';
import en from '../../i18n/locales/en';
const mocks = vi.hoisted(() => ({ user: null as any, read: vi.fn(), summary: vi.fn() }));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => mocks.user }));
vi.mock('../../src/modules/ranking/services/CollectionStatisticsService', () => ({
  default: { read: mocks.read },
}));
vi.mock('../../src/modules/ranking/services/RankingCatalogService', () => ({
  default: { summary: mocks.summary },
}));
import View from '../../src/modules/ranking/views/CollectionStatisticsView.vue';
const data = {
  totalMovies: 2,
  totalRuntime: 220,
  averageRuntime: 110,
  averageRating: 0,
  ratingCount: 1,
  moviesByGenre: [{ genreId: 1, name: 'Drama', tmdbId: 18, count: 2 }],
  moviesByMonth: ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map(
    (month) => ({ month, count: 0 }),
  ),
  personal: {
    ratingCount: 1,
    averageRating: 0,
    averageRuntime: 110,
    moviesAdded: 1,
    totalRuntime: 110,
    ratedMovies: 1,
  },
};
const collection = '11111111-1111-4111-8111-111111111111';
let wrapper: ReturnType<typeof mount> | undefined;
beforeEach(() => {
  vi.resetAllMocks();
  mocks.user = reactive({ user: { id: 'a', generation: 'g', isLoged: true } });
  mocks.summary.mockResolvedValue({ name: 'Cinema', capabilities: ['READ'] });
  mocks.read.mockResolvedValue(data);
});
afterEach(() => wrapper?.unmount());
test('scoped statistics display real zero score and clear on session change', async () => {
  wrapper = mount(View, {
    props: { rankingId: collection },
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
      stubs: {
        NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
        ClientOnly: true,
        MovieByGenderChart: true,
      },
    },
  });
  await flushPromises();
  expect(mocks.read).toHaveBeenCalledWith(collection, expect.any(AbortSignal));
  expect(wrapper.text()).toContain('Cinema');
  expect(wrapper.text()).toContain('0.0 / 10');
  expect(wrapper.text()).toContain('3h 40min');
  expect(wrapper.get('a').attributes('href')).toBe('/movies/collections/' + collection);
  mocks.user.user.isLoged = false;
  await flushPromises();
  expect(wrapper.text()).not.toContain('Cinema');
  expect(wrapper.text()).not.toContain('3h 40min');
});
