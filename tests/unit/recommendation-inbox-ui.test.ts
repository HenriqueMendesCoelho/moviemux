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
  user: { user: { id: 'viewer', generation: 'one', isLoged: true } },
  watchlists: [] as unknown[],
}));
vi.mock('~/modules/recommendations/service', () => ({ RecommendationService: kit }));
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
