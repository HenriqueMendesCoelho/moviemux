import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { reactive } from 'vue';
import {
  readFollowedPage,
  readFollowStatus,
  readFollowerPage,
} from 'src/modules/movie-watchlist/follow-contract';
import { notificationDestination, readNotificationItem } from 'src/modules/notifications/contract';
const kit = vi.hoisted(() => ({
  user: { user: { id: 'reader', generation: 'one', isLoged: true } },
  status: vi.fn(),
  follow: vi.fn(),
  unfollow: vi.fn(),
  page: vi.fn(),
  followers: vi.fn(),
}));
vi.mock('src/core/stores/UserStore', () => ({ useUserStore: () => reactive(kit.user) }));
vi.mock('src/modules/movie-watchlist/services/WatchlistFollowService', () => ({
  WatchlistFollowService: kit,
}));
import Controls from 'src/modules/movie-watchlist/components/WatchlistFollowControls.vue';
import Followers from 'src/modules/movie-watchlist/components/WatchlistFollowers.vue';
import Section from 'src/modules/movie-watchlist/components/FollowedWatchlistsSection.vue';
const id = '00000000-0000-4000-8000-000000000001';
const id2 = '00000000-0000-4000-8000-000000000002';
const row = {
  id,
  name: 'Fictional list',
  owner_name: 'Owner',
  movie_count: 3,
  muted: false,
  followed_at: '2026-12-02T12:20:00Z',
  updated_at: null,
};
beforeEach(() => {
  vi.resetAllMocks();
  reactive(kit.user).user = { id: 'reader', generation: 'one', isLoged: true };
  kit.status.mockResolvedValue({ following: false, muted: false });
  kit.follow.mockResolvedValue({ following: true, muted: false });
  kit.unfollow.mockResolvedValue(undefined);
  kit.page.mockResolvedValue({ items: [row], next_cursor: null });
  vi.stubGlobal('useNuxtApp', () => ({ runWithContext: (callback: () => unknown) => callback() }));
});
describe('follow contract', () => {
  it('keeps account projection narrow and validates state and page', () => {
    expect(readFollowStatus({ following: true, muted: true })).toEqual({
      following: true,
      muted: true,
    });
    expect(readFollowStatus({ following: false, muted: true })).toBeUndefined();
    expect(readFollowedPage({ items: [row], next_cursor: id }, 1)?.items).toEqual([row]);
    expect(
      readFollowedPage({ items: [{ ...row, private_field: 'x' }], next_cursor: null }, 20),
    ).toBeUndefined();
    expect(readFollowedPage({ items: [row, row], next_cursor: null }, 20)).toBeUndefined();
    expect(readFollowedPage({ items: [row], next_cursor: id2 }, 1)).toBeUndefined();
  });
  it('requires bounded, ordered minimal follower identities', () => {
    const follower = { id, name: 'Viewer', avatar_url: null };
    const next = { id: id2, name: 'Reader', avatar_url: null };
    expect(readFollowerPage({ items: [follower, next], next_cursor: id2 }, 2)?.items).toEqual([
      follower,
      next,
    ]);
    expect(readFollowerPage({ items: [next, follower], next_cursor: null }, 2)).toBeUndefined();
    expect(readFollowerPage({ items: [follower], next_cursor: null }, 1, id)).toBeUndefined();
    expect(
      readFollowerPage({ items: [{ ...follower, muted: true }], next_cursor: null }, 1),
    ).toBeUndefined();
    expect(
      readFollowerPage(
        { items: [{ ...follower, avatar_url: 'https://example.invalid/img' }], next_cursor: null },
        1,
      ),
    ).toBeUndefined();
  });
  it('routes watchlist notices only to the expected list', () => {
    const item = {
      notification_id: id2,
      kind: 'WATCHLIST_MOVIE_ADDED',
      created_at: '2026-12-02T12:20:00Z',
      unread: true,
      title: 'Fictional film',
      collection_name: 'Fictional list',
      scope_id: id,
      target_id: id,
    };
    const parsed = readNotificationItem(item);
    expect(parsed).toBeDefined();
    expect(notificationDestination(parsed!)).toEqual({
      name: 'movie-watchlist-id',
      params: { id },
    });
    expect(readNotificationItem({ ...item, target_id: id2 })).toBeUndefined();
    const followNotice = readNotificationItem({
      ...item,
      kind: 'WATCHLIST_FOLLOWED',
      title: 'Viewer',
    });
    expect(followNotice).toBeDefined();
    expect(notificationDestination(followNotice!)).toEqual({
      name: 'movie-watchlist-id',
      params: { id },
    });
    expect(
      readNotificationItem({ ...item, kind: 'WATCHLIST_FOLLOWED', scope_id: id2 }),
    ).toBeUndefined();
  });
});
describe('follow controls', () => {
  it('uses confirmed state for follow, mute and unfollow', async () => {
    const wrapper = mount(Controls, { props: { listId: id } });
    await flushPromises();
    await wrapper.get('button').trigger('click');
    await flushPromises();
    expect(kit.follow).toHaveBeenCalledWith(id, undefined);
    expect(wrapper.text()).toContain('Seguindo');
    kit.follow.mockResolvedValueOnce({ following: true, muted: true });
    await wrapper.get('button[aria-pressed]').trigger('click');
    await flushPromises();
    expect(kit.follow).toHaveBeenLastCalledWith(id, true);
    expect(wrapper.get('button[aria-pressed]').attributes('aria-pressed')).toBe('true');
    await wrapper.get('button[aria-label="Deixar de seguir"]').trigger('click');
    await flushPromises();
    expect(kit.unfollow).toHaveBeenCalledWith(id);
    expect(wrapper.text()).toContain('Seguir lista');
    wrapper.unmount();
  });
  it('hides stale state after failure and never displays false success', async () => {
    const wrapper = mount(Controls, { props: { listId: id } });
    await flushPromises();
    kit.follow.mockRejectedValueOnce(new Error('unavailable'));
    await wrapper.get('button').trigger('click');
    await flushPromises();
    expect(wrapper.text()).not.toContain('Seguindo');
    expect(wrapper.get('[role=alert]').exists()).toBe(true);
    wrapper.unmount();
  });
  it('discards a pending state on account change', async () => {
    let resolve!: (v: unknown) => void;
    kit.status.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const wrapper = mount(Controls, { props: { listId: id } });
    reactive(kit.user).user.generation = 'two';
    await flushPromises();
    resolve({ following: true, muted: false });
    await flushPromises();
    expect(wrapper.text()).not.toContain('Seguindo');
    wrapper.unmount();
  });
});
describe('followed section', () => {
  it('paginates without own-list editing actions', async () => {
    kit.page.mockResolvedValueOnce({ items: [row], next_cursor: id });
    kit.page.mockResolvedValueOnce({
      items: [{ ...row, id: id2, name: 'Second' }],
      next_cursor: null,
    });
    const wrapper = mount(Section, {
      global: { stubs: { RouterLink: { props: ['to'], template: '<a><slot/></a>' } } },
    });
    await flushPromises();
    expect(wrapper.findAll('article')).toHaveLength(1);
    await wrapper.get('button').trigger('click');
    await flushPromises();
    expect(kit.page).toHaveBeenLastCalledWith(id);
    expect(wrapper.findAll('article')).toHaveLength(2);
    expect(wrapper.text()).not.toContain('Excluir');
    wrapper.unmount();
  });
});

describe('owner follower directory', () => {
  it('fetches only on open and paginates current identities', async () => {
    const first = { id, name: 'First follower', avatar_url: null };
    const second = { id: id2, name: 'Second follower', avatar_url: null };
    kit.followers.mockResolvedValueOnce({ items: [first], next_cursor: id });
    kit.followers.mockResolvedValueOnce({ items: [second], next_cursor: null });
    const wrapper = mount(Followers, { props: { listId: id, disabled: false } });
    expect(kit.followers).not.toHaveBeenCalled();
    await wrapper.get('button').trigger('click');
    await flushPromises();
    expect(kit.followers).toHaveBeenCalledWith(id, undefined);
    expect(wrapper.text()).toContain('First follower');
    const more = wrapper.findAll('button').find((button) => button.text() === 'Mostrar mais')!;
    await more.trigger('click');
    await flushPromises();
    expect(kit.followers).toHaveBeenLastCalledWith(id, id);
    expect(wrapper.text()).toContain('Second follower');
    wrapper.unmount();
  });
  it('discards pending directory upon active account change', async () => {
    let resolve!: (v: unknown) => void;
    kit.followers.mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
    const wrapper = mount(Followers, { props: { listId: id, disabled: false } });
    await wrapper.get('button').trigger('click');
    reactive(kit.user).user.generation = 'another';
    resolve({ items: [{ id, name: 'Private follower', avatar_url: null }], next_cursor: null });
    await flushPromises();
    expect(wrapper.text()).not.toContain('Private follower');
    wrapper.unmount();
  });
});
