import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { defineComponent, h, reactive } from 'vue';
import type { RecommendationItem } from '../../src/modules/recommendations/contract';

const kit = vi.hoisted(() => ({
  list: vi.fn(),
  markRead: vi.fn(),
  respond: vi.fn(),
  unreadCount: vi.fn(),
  getWatchlists: vi.fn(),
  addMovie: vi.fn(),
  user: { user: { id: 'viewer', generation: 'one', isLoged: true }, csrfToken: 'csrf-one' },
  realtime: vi.fn(),
  realtimeEnabled: false,
  watchlists: [] as unknown[],
}));
vi.mock('~/modules/recommendations/service', () => ({ RecommendationService: kit }));
vi.mock('~/modules/recommendations/realtime', () => ({
  createRecommendationRealtime: kit.realtime,
}));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => reactive(kit.user) }));
vi.mock('~/modules/movie-watchlist/stores/MovieWatchlistStore', () => ({
  useMovieWatchlistStore: () => reactive(kit),
}));
vi.mock('~/modules/progression/components/AccountIdentityBadges.vue', () => ({
  default: { props: ['badge'], template: '<span class="earned-badge" v-if="badge">badge</span>' },
}));
vi.mock('~/core/components/BaseDialogFormMovieSummary.vue', () => ({
  default: {
    props: ['modelValue', 'movieId'],
    template: '<div v-if="modelValue" class="movie-details">{{ movieId }}</div>',
  },
}));
import Inbox from '../../src/modules/recommendations/views/RecommendationInboxView.vue';
import {
  provideRecommendationUnread,
  useRecommendationUnread,
} from '../../src/modules/recommendations/unread';

function row(
  id = '00000000-0000-0000-0000-000000000001',
  extra: Partial<RecommendationItem> = {},
): RecommendationItem {
  return {
    recommendation_id: id,
    direction: 'INCOMING',
    counterpart: {
      display_name: 'Ana Cinema',
      avatar_url: null,
      progression_badge: { highest_level_badge: 10, legacy_badge: true },
    },
    media_type: 'MOVIE',
    tmdb_id: 123,
    title: 'A descoberta',
    poster_path: '/poster.jpg',
    message: '<b>Excelente</b>',
    created_at: '2026-11-30T10:00:00Z',
    unread: true,
    response: null,
    responded_at: null,
    ...extra,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  const user = reactive(kit.user);
  user.user.id = 'viewer';
  user.user.generation = 'one';
  user.user.isLoged = true;
  user.csrfToken = 'csrf-one';
  kit.realtimeEnabled = false;
  vi.stubGlobal('useRuntimeConfig', () => ({
    public: {
      tmdbImageBase: 'https://images.test/t/p',
      recommendationRealtimeEnabled: kit.realtimeEnabled,
    },
  }));
  kit.watchlists = [
    { id: 'own-list', name: 'Minha lista', user: { id: 'viewer' }, movies_wishlists: [] },
    { id: 'other-list', name: 'Lista alheia', user: { id: 'other' }, movies_wishlists: [] },
  ];
  kit.list.mockResolvedValue({ items: [row()], next_cursor: null });
  kit.markRead.mockResolvedValue(undefined);
  kit.respond.mockResolvedValue(
    row(undefined, { response: 'Adorei!', unread: false, responded_at: '2026-11-30T10:10:00Z' }),
  );
  kit.unreadCount.mockResolvedValue(1);
  kit.getWatchlists.mockResolvedValue(true);
  kit.addMovie.mockResolvedValue(true);
});

describe('private recommendation inbox', () => {
  it('loads own incoming cards, plain message and earned identity; reads only explicitly', async () => {
    const wrapper = mount(Inbox);
    await flushPromises();
    expect(kit.list).toHaveBeenCalledExactlyOnceWith('INCOMING', undefined, 20);
    expect(wrapper.find('.mm-recommendation-card').text()).toContain('Ana Cinema');
    expect(wrapper.find('.earned-badge').exists()).toBe(true);
    expect(wrapper.find('.mm-recommendation-preview').text()).toBe('<b>Excelente</b>');
    expect(wrapper.find('.mm-recommendation-message').exists()).toBe(false);
    expect(wrapper.get('.mm-recommendation-toggle').attributes('aria-expanded')).toBe('false');
    await wrapper.get('.mm-recommendation-toggle').trigger('click');
    expect(wrapper.get('.mm-recommendation-toggle').attributes('aria-expanded')).toBe('true');
    expect(wrapper.find('.mm-recommendation-message').text()).toBe('<b>Excelente</b>');
    expect(wrapper.find('.mm-recommendation-message b').exists()).toBe(false);
    expect(wrapper.find('.mm-recommendation-unread-chip').exists()).toBe(true);
    expect(kit.markRead).not.toHaveBeenCalled();
    await wrapper.get('.mm-recommendation-mark-read').trigger('click');
    await flushPromises();
    expect(kit.markRead).toHaveBeenCalledExactlyOnceWith(row().recommendation_id);
    expect(wrapper.find('.mm-recommendation-unread-chip').exists()).toBe(false);
    expect(wrapper.text()).toContain('Recomendação marcada como lida.');
    wrapper.unmount();
  });

  it('allows one confirmed recipient reply, not an outgoing response', async () => {
    const wrapper = mount(Inbox);
    await flushPromises();
    await wrapper.get('.mm-recommendation-toggle').trigger('click');
    await wrapper.get('.mm-recommendation-reply-button').trigger('click');
    await wrapper.get('textarea').setValue(' Adorei! ');
    await wrapper.get('.mm-recommendation-reply').trigger('submit');
    await flushPromises();
    expect(kit.respond).toHaveBeenCalledExactlyOnceWith(row().recommendation_id, 'Adorei!');
    expect(wrapper.get('.mm-recommendation-response').text()).toContain('Adorei!');
    expect(wrapper.find('.mm-recommendation-reply-button').exists()).toBe(false);
    expect(wrapper.find('.mm-recommendation-unread-chip').exists()).toBe(false);
    kit.list.mockResolvedValue({
      items: [row(undefined, { direction: 'OUTGOING' })],
      next_cursor: null,
    });
    await wrapper.findAll('.mm-recommendation-tab')[1]!.trigger('click');
    await flushPromises();
    expect(wrapper.emitted('directionChange')).toEqual([['OUTGOING']]);
    expect(wrapper.find('.mm-recommendation-reply-button').exists()).toBe(false);
    expect(kit.list).toHaveBeenLastCalledWith('OUTGOING', undefined, 20);
    wrapper.unmount();
  });

  it('selects sent on direct entry, paginates, and does not replace history on focus', async () => {
    const second = row('00000000-0000-0000-0000-000000000002', {
      direction: 'OUTGOING',
      title: 'Outra história',
    });
    const first = row(undefined, { direction: 'OUTGOING' });
    kit.list
      .mockResolvedValueOnce({ items: [first], next_cursor: first.recommendation_id })
      .mockResolvedValueOnce({ items: [second], next_cursor: null });
    const wrapper = mount(Inbox, { props: { requestedDirection: 'OUTGOING' } });
    await flushPromises();
    expect(kit.list).toHaveBeenCalledExactlyOnceWith('OUTGOING', undefined, 20);
    await wrapper.get('.mm-recommendation-more button').trigger('click');
    await flushPromises();
    expect(kit.list).toHaveBeenLastCalledWith('OUTGOING', first.recommendation_id, 20);
    expect(wrapper.findAll('.mm-recommendation-card')).toHaveLength(2);
    window.dispatchEvent(new Event('focus'));
    await flushPromises();
    expect(kit.list).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });

  it('preserves accumulated history, expansion and draft across independent tabs', async () => {
    const first = row();
    const second = row('00000000-0000-0000-0000-000000000002', { title: 'Older item' });
    kit.list
      .mockResolvedValueOnce({ items: [first], next_cursor: first.recommendation_id })
      .mockResolvedValueOnce({ items: [second], next_cursor: null })
      .mockResolvedValueOnce({
        items: [
          row('00000000-0000-0000-0000-000000000004', {
            direction: 'OUTGOING',
            title: 'Sent only',
          }),
        ],
        next_cursor: null,
      });
    const w = mount(Inbox);
    await flushPromises();
    await w.get('.mm-recommendation-more button').trigger('click');
    await flushPromises();
    await w.findAll('.mm-recommendation-toggle')[0]!.trigger('click');
    await w.get('.mm-recommendation-reply-button').trigger('click');
    await w.get('textarea').setValue('Draft preserved');
    await w.findAll('.mm-recommendation-tab')[1]!.trigger('click');
    await flushPromises();
    expect(w.text()).toContain('Sent only');
    expect(w.text()).not.toContain('Older item');
    await w.findAll('.mm-recommendation-tab')[0]!.trigger('click');
    await flushPromises();
    expect(w.text()).toContain('Older item');
    expect(w.findAll('.mm-recommendation-card')).toHaveLength(2);
    expect((w.get('textarea').element as HTMLTextAreaElement).value).toBe('Draft preserved');
    expect(kit.list).toHaveBeenCalledTimes(3);
    w.unmount();
  });
  it('deduplicates and retries an older page without losing current history', async () => {
    const first = row();
    const second = row('00000000-0000-0000-0000-000000000002');
    kit.list
      .mockResolvedValueOnce({ items: [first], next_cursor: first.recommendation_id })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ items: [first, second], next_cursor: null });
    const w = mount(Inbox);
    await flushPromises();
    await w.get('.mm-recommendation-more button').trigger('click');
    await flushPromises();
    expect(w.findAll('.mm-recommendation-card')).toHaveLength(1);
    await w.get('.mm-recommendation-alert button').trigger('click');
    await flushPromises();
    expect(kit.list).toHaveBeenLastCalledWith('INCOMING', first.recommendation_id, 20);
    expect(w.findAll('.mm-recommendation-card')).toHaveLength(2);
    w.unmount();
  });
  it('automatically paginates once per intersection and pauses after an error', async () => {
    const first = row();
    const second = row('00000000-0000-0000-0000-000000000002');
    let trigger: (entries: IntersectionObserverEntry[]) => void = () => {};
    class Observer {
      constructor(callback: (entries: IntersectionObserverEntry[]) => void) {
        trigger = callback;
      }
      observe() {}
      disconnect() {}
    }
    vi.stubGlobal('IntersectionObserver', Observer);
    let reject!: (reason: Error) => void;
    kit.list
      .mockResolvedValueOnce({ items: [first], next_cursor: first.recommendation_id })
      .mockReturnValueOnce(
        new Promise((_, r) => {
          reject = r;
        }),
      )
      .mockResolvedValueOnce({ items: [second], next_cursor: null });
    const wrapper = mount(Inbox);
    try {
      await flushPromises();
      const batch = [{ isIntersecting: true } as IntersectionObserverEntry];
      const old = trigger;
      old(batch);
      old(batch);
      await flushPromises();
      expect(kit.list).toHaveBeenCalledTimes(2);
      reject(new Error('offline'));
      await flushPromises();
      old(batch);
      window.dispatchEvent(new Event('focus'));
      await flushPromises();
      expect(kit.list).toHaveBeenCalledTimes(2);
      expect(wrapper.findAll('.mm-recommendation-card')).toHaveLength(1);
      await wrapper.get('.mm-recommendation-alert button').trigger('click');
      await flushPromises();
      expect(wrapper.findAll('.mm-recommendation-card')).toHaveLength(2);
      expect(kit.list).toHaveBeenLastCalledWith('INCOMING', first.recommendation_id, 20);
    } finally {
      wrapper.unmount();
      vi.unstubAllGlobals();
    }
  });
  it('clears both tab caches immediately on account generation change', async () => {
    kit.list
      .mockResolvedValueOnce({ items: [row()], next_cursor: null })
      .mockResolvedValueOnce({
        items: [
          row('00000000-0000-0000-0000-000000000003', { direction: 'OUTGOING', title: 'Old sent' }),
        ],
        next_cursor: null,
      })
      .mockResolvedValue({ items: [], next_cursor: null });
    const w = mount(Inbox);
    await flushPromises();
    await w.findAll('.mm-recommendation-tab')[1]!.trigger('click');
    await flushPromises();
    expect(w.text()).toContain('Old sent');
    reactive(kit.user).user.generation = 'two';
    await flushPromises();
    expect(w.text()).not.toContain('Old sent');
    await w.findAll('.mm-recommendation-tab')[1]!.trigger('click');
    await flushPromises();
    expect(w.text()).not.toContain('Old sent');
    expect(w.text()).not.toContain('Ana Cinema');
    w.unmount();
  });
  it('deep-links to a returned older item, expands only it, and never marks read', async () => {
    const first = row();
    const target = row('00000000-0000-0000-0000-000000000002', { title: 'Target item' });
    kit.list
      .mockResolvedValueOnce({ items: [first], next_cursor: first.recommendation_id })
      .mockResolvedValueOnce({ items: [target], next_cursor: null });
    const w = mount(Inbox, { props: { requestedRecommendation: target.recommendation_id } });
    await flushPromises();
    expect(kit.list).toHaveBeenCalledTimes(2);
    expect(
      w.findAll('.mm-recommendation-toggle').map((x) => x.attributes('aria-expanded')),
    ).toEqual(['false', 'true']);
    expect(kit.markRead).not.toHaveBeenCalled();
    expect(kit.respond).not.toHaveBeenCalled();
    w.unmount();
  });

  it('opens movie details, own watchlists only, and TV canonical provider link', async () => {
    kit.list.mockResolvedValue({
      items: [
        row(),
        row('00000000-0000-0000-0000-000000000003', {
          media_type: 'TV',
          title: 'Outra série',
          tmdb_id: 456,
        }),
      ],
      next_cursor: null,
    });
    const wrapper = mount(Inbox);
    await flushPromises();
    const movie = wrapper.findAll('.mm-recommendation-card')[0]!;
    const tv = wrapper.findAll('.mm-recommendation-card')[1]!;
    await movie.get('.mm-recommendation-toggle').trigger('click');
    await tv.get('.mm-recommendation-toggle').trigger('click');
    expect(tv.find('a').attributes('href')).toBe('https://www.themoviedb.org/tv/456');
    expect(tv.find('.mm-recommendation-media-actions button').exists()).toBe(false);
    const actions = movie.findAll('.mm-recommendation-media-actions button');
    await actions[0]!.trigger('click');
    expect(wrapper.get('.movie-details').text()).toBe('123');
    await actions[1]!.trigger('click');
    await flushPromises();
    expect(kit.getWatchlists).toHaveBeenCalledOnce();
    expect(wrapper.find('.mm-watchlist-menu').text()).toContain('Minha lista');
    expect(wrapper.find('.mm-watchlist-menu').text()).not.toContain('Lista alheia');
    await wrapper.get('.mm-watchlist-menu button').trigger('click');
    await flushPromises();
    expect(kit.addMovie).toHaveBeenCalledExactlyOnceWith('own-list', 123);
    expect(wrapper.text()).toContain('Filme adicionado à lista.');
    wrapper.unmount();
  });

  it('immediately clears old account data and rejects stale list completion after generation change', async () => {
    let complete!: (value: unknown) => void;
    kit.list.mockResolvedValueOnce({ items: [row()], next_cursor: null });
    const wrapper = mount(Inbox);
    await flushPromises();
    expect(wrapper.text()).toContain('Ana Cinema');
    kit.list.mockReturnValueOnce(
      new Promise((resolve) => {
        complete = resolve;
      }),
    );
    window.dispatchEvent(new Event('focus'));
    await flushPromises();
    expect(kit.list).toHaveBeenCalledTimes(2);
    kit.list.mockResolvedValueOnce({ items: [], next_cursor: null });
    reactive(kit.user).user.generation = 'two';
    await flushPromises();
    expect(wrapper.text()).not.toContain('Ana Cinema');
    complete({ items: [row()], next_cursor: null });
    await flushPromises();
    expect(wrapper.text()).not.toContain('Ana Cinema');
    expect(wrapper.text()).toContain('Nenhuma recomendação recebida ainda.');
    wrapper.unmount();
  });
});

describe('session-scoped unread provider', () => {
  function mountProvider() {
    const Child = defineComponent({
      setup() {
        const unread = useRecommendationUnread();
        return () => h('span', { id: 'unread-count' }, String(unread.count.value ?? 'unknown'));
      },
    });
    return mount(
      defineComponent({
        setup() {
          provideRecommendationUnread();
          return () => h(Child);
        },
      }),
    );
  }

  it('loads once, refreshes on focus, and clears on logout without background requests', async () => {
    const wrapper = mountProvider();
    await flushPromises();
    expect(wrapper.get('#unread-count').text()).toBe('1');
    expect(kit.realtime).not.toHaveBeenCalled();
    kit.unreadCount.mockResolvedValue(5);
    window.dispatchEvent(new Event('focus'));
    await flushPromises();
    expect(wrapper.get('#unread-count').text()).toBe('5');
    reactive(kit.user).user.isLoged = false;
    await flushPromises();
    expect(wrapper.get('#unread-count').text()).toBe('unknown');
    window.dispatchEvent(new Event('focus'));
    await flushPromises();
    expect(kit.unreadCount).toHaveBeenCalledTimes(2);
    wrapper.unmount();
  });

  it('does not publish old account count when request resolves after generation change', async () => {
    let complete!: (value: number) => void;
    kit.unreadCount
      .mockReturnValueOnce(
        new Promise((resolve) => {
          complete = resolve;
        }),
      )
      .mockResolvedValueOnce(2);
    const wrapper = mountProvider();
    await flushPromises();
    reactive(kit.user).user.generation = 'two';
    await flushPromises();
    expect(wrapper.get('#unread-count').text()).toBe('2');
    complete(99);
    await flushPromises();
    expect(wrapper.get('#unread-count').text()).toBe('2');
    wrapper.unmount();
  });
});

describe('opt-in recommendation realtime REST reconciliation', () => {
  it('cleans up old generation immediately and does not reuse its CSRF or callback', async () => {
    kit.realtimeEnabled = true;
    const stopOne = vi.fn();
    const stopTwo = vi.fn();
    kit.realtime.mockReturnValueOnce({ stop: stopOne }).mockReturnValueOnce({ stop: stopTwo });
    let state!: ReturnType<typeof useRecommendationUnread>;
    const wrapper = mount(
      defineComponent({
        setup() {
          provideRecommendationUnread();
          const Child = defineComponent({
            setup() {
              state = useRecommendationUnread();
              return () => h('span', String(state.count.value));
            },
          });
          return () => h(Child);
        },
      }),
    );
    await flushPromises();
    expect(kit.realtime).toHaveBeenCalledExactlyOnceWith('csrf-one', expect.any(Function));
    const oldHint = kit.realtime.mock.calls[0]![1] as () => Promise<void>;
    await oldHint();
    expect(state.revision.value).toBe(1);
    const user = reactive(kit.user);
    user.user.generation = 'two';
    user.csrfToken = 'csrf-two';
    expect(stopOne).toHaveBeenCalledOnce();
    await flushPromises();
    expect(kit.realtime).toHaveBeenCalledTimes(2);
    expect(kit.realtime).toHaveBeenLastCalledWith('csrf-two', expect.any(Function));
    await oldHint();
    expect(state.revision.value).toBe(1);
    const newHint = kit.realtime.mock.calls[1]![1] as () => Promise<void>;
    await newHint();
    expect(state.revision.value).toBe(2);
    user.user.isLoged = false;
    expect(stopTwo).toHaveBeenCalledOnce();
    await newHint();
    expect(state.revision.value).toBe(2);
    wrapper.unmount();
  });

  it('refetches the inbox from REST and defers invalidation while an unsent reply is open', async () => {
    kit.realtimeEnabled = true;
    kit.realtime.mockReturnValue({ stop: vi.fn() });
    const wrapper = mount(
      defineComponent({
        setup() {
          provideRecommendationUnread();
          return () => h(Inbox);
        },
      }),
    );
    await flushPromises();
    expect(kit.list).toHaveBeenCalledOnce();
    const hint = kit.realtime.mock.calls[0]![1] as () => Promise<void>;
    kit.list.mockResolvedValue({
      items: [row(undefined, { title: 'New REST snapshot' })],
      next_cursor: null,
    });
    await hint();
    await flushPromises();
    expect(kit.list).toHaveBeenCalledTimes(2);
    expect(wrapper.text()).toContain('New REST snapshot');
    await wrapper.get('.mm-recommendation-toggle').trigger('click');
    await wrapper.get('.mm-recommendation-reply-button').trigger('click');
    await wrapper.get('textarea').setValue('Draft');
    kit.list.mockResolvedValue({
      items: [row(undefined, { title: 'Later REST snapshot' })],
      next_cursor: null,
    });
    await hint();
    await flushPromises();
    expect(kit.list).toHaveBeenCalledTimes(2);
    expect((wrapper.get('textarea').element as HTMLTextAreaElement).value).toBe('Draft');
    await wrapper.get('.mm-recommendation-reply button[type=button]').trigger('click');
    await flushPromises();
    expect(kit.list).toHaveBeenCalledTimes(3);
    expect(wrapper.text()).toContain('Later REST snapshot');
    wrapper.unmount();
  });
});
