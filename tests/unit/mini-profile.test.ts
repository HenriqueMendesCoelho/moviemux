import { mount, flushPromises } from '@vue/test-utils';
import { describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import MiniProfileName from '../../src/modules/profile/mini-profile/components/MiniProfileName.vue';
import {
  isMiniProfilePath,
  miniProfilePath,
  movieReviewPath,
  readMiniProfile,
} from '../../src/modules/profile/mini-profile/contract';

const harness = vi.hoisted(() => ({
  get: vi.fn(),
  session: { user: { id: 'viewer', generation: 'one', isLoged: true } },
}));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => reactive(harness.session) }));
vi.mock('../../src/modules/profile/mini-profile/services/MiniProfileService', () => ({
  readProfile: harness.get,
}));
const first = '00000000-0000-4000-8000-000000000001';
const ids = { rankingId: first, entryId: first, roundId: first, publicCode: first };
const payload = {
  display_name: 'Caio',
  avatar_url: null,
  member_since: '2025-01',
  level: 4,
  progress: 40,
  progression_badge: { highest_level_badge: null, legacy_badge: false },
  public_watchlists: [{ id: first, name: 'Favoritos' }],
};
describe('mini-profile', () => {
  it('accepts only the bounded contextual request and public list projection', () => {
    expect(movieReviewPath(ids)).toBe(
      '/mini-profiles/movie-review/' + Array(4).fill(first).join('/'),
    );
    expect(movieReviewPath({ ...ids, publicCode: '../users' })).toBeUndefined();
    expect(readMiniProfile(payload)?.lists[0]?.name).toBe('Favoritos');
    expect(readMiniProfile({ ...payload, email: 'no@example.invalid' })).toBeUndefined();
    expect(readMiniProfile({ ...payload, display_name: 'no@example.invalid' })).toBeUndefined();
    expect(
      readMiniProfile({
        ...payload,
        public_watchlists: [{ ...payload.public_watchlists[0], shareable: false }],
      }),
    ).toBeUndefined();
  });

  it('accepts one contextual follower path and validates the optional aggregate', () => {
    const path = miniProfilePath({ kind: 'watchlist-follower', id: first, listId: first });
    expect(path).toBe('/mini-profiles/watchlist-follower/' + first + '/' + first);
    expect(isMiniProfilePath(path!)).toBe(true);
    expect(
      miniProfilePath({ kind: 'watchlist-follower', id: first, listId: '../users' }),
    ).toBeUndefined();
    expect(isMiniProfilePath('/mini-profiles/watchlist-follower/' + first)).toBe(false);
    expect(readMiniProfile(payload)?.watchlistFollowerCount).toBeUndefined();
    expect(
      readMiniProfile({ ...payload, watchlist_follower_count: 0 })?.watchlistFollowerCount,
    ).toBe(0);
    expect(
      readMiniProfile({ ...payload, watchlist_follower_count: 12 })?.watchlistFollowerCount,
    ).toBe(12);
    expect(readMiniProfile({ ...payload, watchlist_follower_count: -1 })).toBeUndefined();
    expect(readMiniProfile({ ...payload, watchlist_follower_count: '12' })).toBeUndefined();
  });

  it('loads only on click, lists public watchlists and does not retain a previous session', async () => {
    vi.stubGlobal('useNuxtApp', () => ({
      runWithContext: (callback: () => unknown) => callback(),
    }));
    const resolved = readMiniProfile(payload);
    harness.get.mockResolvedValueOnce(resolved);
    const wrapper = mount(MiniProfileName, {
      attachTo: document.body,
      props: { label: 'Caio', reference: ids },
      global: {
        stubs: {
          NuxtLink: { template: '<a><slot /></a>' },
          AccountAvatar: true,
          AccountIdentityBadges: true,
        },
      },
    });
    try {
      expect(harness.get).not.toHaveBeenCalled();
      await wrapper.get('button').trigger('click');
      await flushPromises();
      expect(harness.get).toHaveBeenCalledOnce();
      expect(document.querySelector('.mm-mini-profile')?.textContent).toContain('Favoritos');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      expect(document.activeElement).toBe(wrapper.get('button').element);
      let finish: (value: typeof resolved) => void = () => {};
      harness.get.mockReturnValueOnce(
        new Promise((resolve) => {
          finish = resolve;
        }),
      );
      await wrapper.get('button').trigger('click');
      reactive(harness.session).user.generation = 'two';
      finish(resolved);
      await flushPromises();
      expect(document.querySelector('.mm-mini-profile')).toBeNull();
    } finally {
      wrapper.unmount();
    }
  });
});
