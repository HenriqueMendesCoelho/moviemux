import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { reactive } from 'vue';
import type { NotificationItem } from '../../src/modules/notifications/contract';
import {
  readNotificationCount,
  readNotificationPage,
  notificationDestination,
} from '../../src/modules/notifications/contract';
const kit = vi.hoisted(() => ({
  user: { user: { id: 'viewer', generation: 'one', isLoged: true } },
  unread: vi.fn(),
  page: vi.fn(),
  mark: vi.fn(),
  markAll: vi.fn(),
  push: vi.fn(),
  route: { fullPath: '/home' },
}));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => reactive(kit.user) }));
vi.mock('~/modules/notifications/service', () => ({ NotificationService: kit }));
import Bell from '../../src/modules/notifications/components/NotificationBell.vue';
const id = '00000000-0000-4000-8000-000000000001';
const scope = '00000000-0000-4000-8000-000000000002';
const target = '00000000-0000-4000-8000-000000000003';
const item: NotificationItem = {
  notification_id: id,
  kind: 'COLLECTION_MOVIE_ADDED',
  created_at: '2026-12-02T12:20:00Z',
  unread: true,
  title: 'Filme <b>fictício</b>',
  collection_name: 'Cineminha',
  scope_id: scope,
  target_id: target,
};
beforeEach(() => {
  vi.resetAllMocks();
  reactive(kit.user).user.generation = 'one';
  reactive(kit.user).user.id = 'viewer';
  reactive(kit.user).user.isLoged = true;
  kit.unread.mockResolvedValue(1);
  kit.page.mockResolvedValue({ items: [item], next_cursor: null });
  kit.mark.mockResolvedValue(undefined);
  kit.markAll.mockResolvedValue(undefined);
  kit.push.mockResolvedValue(undefined);
  vi.stubGlobal('useRouter', () => ({ push: kit.push }));
  vi.stubGlobal('useRoute', () => reactive(kit.route));
  vi.stubGlobal('useNuxtApp', () => ({ runWithContext: (callback: () => unknown) => callback() }));
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
});
describe('notification contract', () => {
  it('validates exact typed private projection and rejects extra content or invalid scopes', () => {
    expect(readNotificationPage({ items: [item], next_cursor: null }, 20)?.items).toEqual([item]);
    expect(
      readNotificationPage({ items: [{ ...item, comment: 'concealed' }], next_cursor: null }, 20),
    ).toBeUndefined();
    expect(
      readNotificationPage({ items: [{ ...item, scope_id: null }], next_cursor: null }, 20),
    ).toBeUndefined();
    expect(readNotificationPage({ items: [item, item], next_cursor: null }, 20)).toBeUndefined();
    expect(readNotificationPage({ items: [item], next_cursor: id }, 20)).toBeUndefined();
    expect(readNotificationCount({ count: 0 })).toEqual({ count: 0 });
    expect(readNotificationCount({ count: -1 })).toBeUndefined();
  });
  it('accepts a bounded watchlist owner only for opted-in movie notices', () => {
    const watchlist = { ...item, kind: 'WATCHLIST_MOVIE_ADDED', scope_id: target };
    const page = (entry: object) => ({ items: [entry], next_cursor: null });
    const attributed = { ...watchlist, watchlist_owner_name: 'Lia' };
    expect(readNotificationPage(page(attributed), 20)).toBeUndefined();
    expect(readNotificationPage(page(attributed), 20, undefined, true)?.items).toEqual([
      attributed,
    ]);
    expect(readNotificationPage(page(watchlist), 20, undefined, true)?.items).toEqual([watchlist]);
    expect(
      readNotificationPage(page({ ...attributed, watchlist_owner_name: ' ' }), 20, undefined, true),
    ).toBeUndefined();
    expect(
      readNotificationPage(page({ ...item, watchlist_owner_name: 'Lia' }), 20, undefined, true),
    ).toBeUndefined();
  });
  it('constructs only known route destinations', () => {
    expect(notificationDestination(item)).toEqual({
      name: 'collection-film',
      params: { rankingId: scope, entryId: target },
    });
    expect(
      notificationDestination({
        ...item,
        kind: 'RECOMMENDATION_RECEIVED',
        scope_id: null,
        collection_name: null,
      }),
    ).toEqual({
      name: 'recommendations',
      query: { direction: 'INCOMING', recommendation: target },
    });
    expect(
      notificationDestination({
        ...item,
        kind: 'FRIENDSHIP_REQUESTED',
        scope_id: null,
        collection_name: null,
      }),
    ).toEqual({ name: 'friends', query: { view: 'INCOMING' } });
  });
});
describe('notification bell', () => {
  it('opens a nonmodal popover, shows plain text and count, closes on Escape', async () => {
    const wrapper = mount(Bell, { attachTo: document.body });
    await flushPromises();
    expect(wrapper.get('.notification-count').text()).toBe('1');
    expect(wrapper.find('.notification-popover').exists()).toBe(false);
    await wrapper.get('.notification-toggle').trigger('click');
    await flushPromises();
    expect(wrapper.get('.notification-popover').text()).toContain('Novo filme em Cineminha');
    expect(wrapper.get('.notification-copy').text()).toContain('Filme <b>fictício</b>');
    expect(wrapper.find('.notification-copy b').exists()).toBe(false);
    expect(wrapper.find('dialog').exists()).toBe(false);
    expect(kit.mark).not.toHaveBeenCalled();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();
    expect(wrapper.find('.notification-popover').exists()).toBe(false);
    expect(document.activeElement).toBe(wrapper.get('.notification-toggle').element);
    wrapper.unmount();
  });
  it('distinguishes followed lists with identical names and handles old responses', async () => {
    const movie: NotificationItem = {
      ...item,
      kind: 'WATCHLIST_MOVIE_ADDED',
      scope_id: target,
      collection_name: 'Genérica',
    };
    kit.page.mockResolvedValue({
      items: [
        { ...movie, watchlist_owner_name: 'Lia' },
        { ...movie, notification_id: scope, watchlist_owner_name: 'Rafa' },
        { ...movie, notification_id: target },
      ],
      next_cursor: null,
    });
    const wrapper = mount(Bell);
    try {
      await wrapper.get('.notification-toggle').trigger('click');
      await flushPromises();
      expect(wrapper.findAll('.notification-description').map((row) => row.text())).toEqual([
        'Novo filme na lista Genérica, de Lia',
        'Novo filme na lista Genérica, de Rafa',
        'Novo filme na lista Genérica',
      ]);
      await wrapper.findAll('.notification-link')[1].trigger('click');
      await flushPromises();
      expect(kit.push).toHaveBeenCalledWith(notificationDestination(movie));
    } finally {
      wrapper.unmount();
    }
  });
  it('marks and follows an authorized destination only after confirmation', async () => {
    const wrapper = mount(Bell);
    await flushPromises();
    await wrapper.get('.notification-toggle').trigger('click');
    await flushPromises();
    kit.mark.mockRejectedValueOnce(new Error('stale'));
    await wrapper.get('.notification-link').trigger('click');
    await flushPromises();
    expect(kit.push).not.toHaveBeenCalled();
    expect(wrapper.get('.notification-error').text()).toContain('Não foi possível confirmar');
    await wrapper.get('.notification-link').trigger('click');
    await flushPromises();
    expect(kit.mark).toHaveBeenCalledWith(id);
    expect(kit.push).toHaveBeenCalledWith(notificationDestination(item));
    wrapper.unmount();
  });
  it('clears session data and ignores late response', async () => {
    let finish: (value: unknown) => void = () => {};
    kit.page.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const wrapper = mount(Bell);
    await flushPromises();
    await wrapper.get('.notification-toggle').trigger('click');
    reactive(kit.user).user.generation = 'two';
    reactive(kit.user).user.id = 'new';
    kit.unread.mockResolvedValue(0);
    await flushPromises();
    finish({ items: [item], next_cursor: null });
    await flushPromises();
    expect(wrapper.find('.notification-popover').exists()).toBe(false);
    expect(wrapper.find('.notification-count').exists()).toBe(false);
    wrapper.unmount();
  });
  it('marks all read with a confirmed write and authoritative count refresh', async () => {
    const wrapper = mount(Bell);
    await flushPromises();
    await wrapper.get('.notification-toggle').trigger('click');
    await flushPromises();
    kit.unread.mockResolvedValue(0);
    kit.page.mockResolvedValue({ items: [{ ...item, unread: false }], next_cursor: null });
    await wrapper.get('.notification-mark-all').trigger('click');
    await flushPromises();
    expect(kit.markAll).toHaveBeenCalledOnce();
    expect(wrapper.find('.notification-count').exists()).toBe(false);
    expect(wrapper.find('.notification-row.unread').exists()).toBe(false);
    wrapper.unmount();
  });
});
