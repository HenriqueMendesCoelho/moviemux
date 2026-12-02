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
vi.mock('vue-router', async (original) => ({
  ...(await original<object>()),
  useRoute: () => ({
    name: 'ranking-detail',
    params: { rankingId: '11111111-1111-4111-8111-111111111111' },
    query: {},
  }),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));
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
      stubs: {
        CollectionAddDialog: true,
        NuxtLink: { props: ['to'], template: '<a :href="to"><slot/></a>' },
      },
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

test('confirmed add invalidates in-flight recent and refreshes authoritative active home immediately', async () => {
  const { useCollectionEntryChanges } =
    await import('../../src/modules/ranking/composables/useCollectionEntryChanges');
  mocks.user = reactive({ user: { id: 'owner', isLoged: true, generation: 'session' } });
  mocks.summary.mockResolvedValue({
    ranking_id: id,
    name: 'Cinema',
    capabilities: ['READ', 'ADD_ENTRY'],
  });
  const added = {
    ...film,
    entry_id: '44444444-4444-4444-8444-444444444444',
    english_title: 'New film',
    portuguese_title: 'Novo filme',
  };
  let resolve!: (value: unknown) => void;
  const oldRecent = new Promise((yes) => (resolve = yes));
  let confirmed = false;
  let oldSignal: AbortSignal | undefined;
  mocks.browse.mockImplementation(async (_id, query, signal) => {
    if (query.sort === 'ADDED_DESC' && !confirmed) {
      oldSignal = signal;
      return oldRecent;
    }
    return { items: confirmed ? [added, film] : [film], total: confirmed ? 2 : 1, genres: [] };
  });
  const w = mount(Home, {
    props: { rankingId: id },
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
      stubs: {
        CollectionAddDialog: true,
        NuxtLink: { props: ['to'], template: '<a :href="to"><slot/></a>' },
      },
    },
  });
  await flushPromises();
  confirmed = true;
  const changes = useCollectionEntryChanges();
  changes.record(id, { entryId: added.entry_id, disposition: 'new' });
  await flushPromises();
  expect(oldSignal?.aborted).toBe(true);
  expect(w.get('.mm-recent-strip').text()).toContain('New film');
  expect(w.get('.mm-poster-grid').text()).toContain('New film');
  resolve({ items: [film], total: 1, genres: [] });
  await flushPromises();
  expect(w.get('.mm-recent-strip').text()).toContain('New film');
  expect(w.get('.mm-poster-grid').findAllComponents(Card)).toHaveLength(2);
  w.unmount();
});

test('scoped add refresh retains applied title, sort and loaded pages without fabricating unmatched main cards', async () => {
  const { useCollectionEntryChanges } =
    await import('../../src/modules/ranking/composables/useCollectionEntryChanges');
  mocks.user = reactive({ user: { id: 'owner', isLoged: true, generation: 'session' } });
  mocks.summary.mockResolvedValue({
    ranking_id: id,
    name: 'Cinema',
    capabilities: ['READ', 'ADD_ENTRY'],
  });
  const second = { ...film, entry_id: '33333333-3333-4333-8333-333333333333' };
  const added = {
    ...film,
    entry_id: '44444444-4444-4444-8444-444444444444',
    english_title: 'Unmatched',
    portuguese_title: 'Outro',
  };
  let confirmed = false;
  mocks.browse.mockClear().mockImplementation(async (_id, query) => ({
    items:
      query.sort === 'ADDED_DESC'
        ? confirmed
          ? [added, film]
          : [film]
        : query.page === 2
          ? [second]
          : [film],
    total: 2,
    genres: [],
  }));
  const w = mount(Home, {
    props: { rankingId: id },
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
      stubs: {
        CollectionAddDialog: true,
        NuxtLink: { props: ['to'], template: '<a :href="to"><slot/></a>' },
      },
    },
  });
  await flushPromises();
  await w.get('#collection-search').setValue('Film');
  await w.get('form').trigger('submit');
  await flushPromises();
  await w.get('.mm-load-more button').trigger('click');
  await flushPromises();
  expect(w.get('.mm-poster-grid').findAllComponents(Card)).toHaveLength(2);
  const changes = useCollectionEntryChanges();
  const before = mocks.browse.mock.calls.length;
  changes.record('55555555-5555-4555-8555-555555555555', {
    entryId: added.entry_id,
    disposition: 'new',
  });
  await flushPromises();
  expect(mocks.browse.mock.calls.length).toBe(before);
  confirmed = true;
  changes.record(id, { entryId: added.entry_id, disposition: 'new' });
  await flushPromises();
  const calls = mocks.browse.mock.calls.slice(before).map((call) => call[1]);
  expect(calls).toContainEqual(
    expect.objectContaining({ title: 'Film', sort: 'TITLE_ASC', page: 1 }),
  );
  expect(calls).toContainEqual(
    expect.objectContaining({ title: 'Film', sort: 'TITLE_ASC', page: 2 }),
  );
  expect(w.get('.mm-recent-strip').text()).toContain('Unmatched');
  expect(w.get('.mm-poster-grid').text()).not.toContain('Unmatched');
  expect(w.get('.mm-poster-grid').findAllComponents(Card)).toHaveLength(2);
  mocks.user.user.generation = 'new-session';
  expect(changes.latest(id)).toBeUndefined();
  w.unmount();
});

test('collection card removal menu has aligned semantic trash affordance only when permitted', async () => {
  const global = {
    plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
    stubs: {
      BaseContextMenu: { template: '<div><slot /></div>' },
      BaseCardImage: true,
      NuxtLink: { props: ['to'], template: '<a :href="to"><slot /></a>' },
    },
  };
  const w = mount(Card, { props: { film, rankingId: id, canRemove: true }, global });
  const action = w.get('button.mm-context-danger');
  expect(action.get('svg').attributes('aria-hidden')).toBe('true');
  expect(action.get('svg path').attributes('d')).toContain('M4 7h16');
  expect(action.text()).toContain('Remove film');
  await action.trigger('click');
  expect(w.emitted('remove')).toEqual([[film]]);
  await w.setProps({ canRemove: false });
  expect(w.find('button.mm-context-danger').exists()).toBe(false);
  w.unmount();
});
