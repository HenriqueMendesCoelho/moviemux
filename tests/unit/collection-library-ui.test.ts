import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { reactive } from 'vue';
import { expect, test, vi } from 'vitest';
import en from '../../i18n/locales/en';
import Home from '../../src/modules/ranking/views/CollectionHomeView.vue';
import Card from '../../src/modules/ranking/components/CollectionPosterCard.vue';
import Fab from '../../src/modules/ranking/components/CollectionFloatingActions.vue';
import type { LibraryCard } from '../../src/modules/ranking/utils/collectionLibraryContract';
const mocks = vi.hoisted(() => ({ browse: vi.fn(), summary: vi.fn(), user: null as any }));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => mocks.user }));
vi.mock('../../src/modules/ranking/services/CollectionLibraryService', () => ({
  default: { browse: mocks.browse },
}));
vi.mock('../../src/modules/ranking/services/RankingCatalogService', async (original) => ({
  ...(await original<object>()),
  default: { summary: mocks.summary },
}));
const id = '11111111-1111-4111-8111-111111111111';
const entry = '22222222-2222-4222-8222-222222222222';
const film: LibraryCard = {
  entry_id: entry,
  movie_id: id,
  tmdb_id: 123,
  original_title: 'Film',
  english_title: 'Film',
  portuguese_title: 'Filme',
  url_image: null,
  release_date: '2025-06-15',
  runtime: 120,
  created_at: '2026-11-22T00:00:00Z',
  rating_total: '20',
  rating_votes: '2',
  partial: true,
  round_count: 2,
};
test('original-style collection home has recent, filters, exact detail route, and server-driven pagination', async () => {
  mocks.user = reactive({ user: { isLoged: true, generation: 1 } });
  mocks.summary.mockResolvedValue({
    ranking_id: id,
    name: 'Cinema',
    capabilities: ['READ', 'ADD_ENTRY'],
  });
  mocks.browse.mockImplementation(async (_id, query) => ({
    items:
      query.page === 2 ? [{ ...film, entry_id: '33333333-3333-4333-8333-333333333333' }] : [film],
    total: 2,
    genres: [{ id: 1, name: 'Drama', tmdb_id: 18 }],
  }));
  const w = mount(Home, {
    props: { rankingId: id },
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
      stubs: { NuxtLink: { props: ['to'], template: '<a :href="to"><slot/></a>' } },
    },
  });
  await flushPromises();
  expect(w.text()).toContain('Cinema');
  expect(w.getComponent(Fab).props()).toMatchObject({
    href: '/movies/collections/' + id,
    canAdd: true,
    canManage: false,
  });
  expect(w.find('.mm-recent-strip').exists()).toBe(true);
  expect(w.find('.mm-browse-toolbar-home').exists()).toBe(true);
  expect(w.find('.mm-poster-grid').exists()).toBe(true);
  expect(w.get('.mm-poster-grid').findAllComponents(Card)).toHaveLength(1);
  expect(w.get('.mm-poster-grid a').attributes('href')).toBe(
    `/movies/collections/${id}/films/${entry}`,
  );
  expect(w.get('.mm-poster-grid .mm-rating').text()).toContain('10.0');
  const badge = w.get('.mm-poster-grid .mm-rating-info');
  await badge.trigger('click');
  expect(badge.attributes('aria-expanded')).toBe('true');
  expect(w.get('.mm-poster-grid .mm-rating-tooltip').text()).toContain('2 revealed votes');
  await badge.trigger('keydown', { key: 'Escape' });
  expect(badge.attributes('aria-expanded')).toBe('false');
  expect(mocks.browse).toHaveBeenCalledWith(
    id,
    expect.objectContaining({ sort: 'ADDED_DESC', size: 10 }),
    expect.any(AbortSignal),
  );
  await w.get('.mm-load-more button').trigger('click');
  await flushPromises();
  expect(w.get('.mm-poster-grid').findAllComponents(Card)).toHaveLength(2);
  await w.get('#collection-search').setValue('Film');
  await w.get('form').trigger('submit');
  await flushPromises();
  expect(mocks.browse).toHaveBeenLastCalledWith(
    id,
    expect.objectContaining({ title: 'Film', page: 1 }),
    expect.any(AbortSignal),
  );
  expect(w.get('.mm-poster-grid').findAllComponents(Card)).toHaveLength(1);
  mocks.user.user.isLoged = false;
  await flushPromises();
  expect(w.find('.mm-poster-grid').exists()).toBe(false);
  expect(w.findComponent(Fab).exists()).toBe(false);
  w.unmount();
});
