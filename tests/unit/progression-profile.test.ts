import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { useUserStore } from '../../src/core/stores/UserStore';
import { ProgressionService } from '../../src/modules/progression/services/ProgressionService';
import { useProgressionStore } from '../../src/modules/progression/utils/progressionStore';
import { badgeArtwork } from '../../src/modules/progression/utils/badgeArtwork';
import {
  navigationForRoute,
  milestones,
  readProgression,
  formatXp,
  progressRatio,
} from '../../src/modules/progression/utils/progressionContract';
import ProfileProgression from '../../src/modules/progression/components/ProfileProgression.vue';
import AdminLegacyControl from '../../src/modules/progression/components/AdminLegacyControl.vue';
import pt from '../../i18n/locales/pt-BR';
const me = {
  policy_version: 'xp-v1' as const,
  level: 93,
  total_xp: '12345.6',
  xp_into_level: '13.5',
  xp_to_next_level: '86.5',
  highest_level_badge: 90 as const,
  legacy_badge: true,
};
const uuid = '28a4a317-4772-4f87-9ee2-60b4c68311bb';
let pinia: ReturnType<typeof createPinia>;
beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  const session = useUserStore();
  session.user.generation = 'fixture';
  session.user.isLoged = true;
  vi.spyOn(ProgressionService, 'get').mockResolvedValue(me);
});
afterEach(() => vi.restoreAllMocks());
test('all original milestone art is finite and individually distinct, level is not limited', () => {
  expect(badgeArtwork.map((x) => x.milestone)).toEqual(milestones);
  expect(new Set(badgeArtwork.map((x) => x.motif)).size).toBe(19);
  expect(readProgression({ ...me, level: 1200, highest_level_badge: 1000 })).toBeTruthy();
  expect(readProgression({ ...me, level: 9, highest_level_badge: null })).toBeTruthy();
  expect(readProgression({ ...me, level: 101, highest_level_badge: 100 })).toBeTruthy();
  expect(readProgression({ ...me, level: 100, highest_level_badge: 90 })).toBeUndefined();
  expect(formatXp('12345.6', 'pt-BR')).toBe('12.345,6');
  expect(progressRatio(me)).toBe(13.5);
});
test('profile presents progress, explicit locked/earned status and independent Legacy medal', async () => {
  const w = mount(ProfileProgression, { global: { plugins: [pinia] } });
  await flushPromises();
  expect(w.get('[role=progressbar]').attributes('aria-valuenow')).toBe('13.5');
  expect(w.findAll('.xp-badge')).toHaveLength(19);
  expect(w.findAll('.xp-badge.xp-earned')).toHaveLength(9);
  expect(w.findAll('.xp-badge.xp-locked')).toHaveLength(10);
  expect(w.get('.xp-legacy').text()).toContain(pt.progression.earned);
  expect(w.get('.xp-legacy').classes()).toContain('xp-earned');
  expect(w.text()).toContain('12.345,6');
  expect(w.findAll('svg[aria-hidden=true]').length).toBeGreaterThan(20);
  w.unmount();
});
test('profile error stays recoverable and does not fabricate level', async () => {
  vi.mocked(ProgressionService.get).mockRejectedValueOnce(new Error('unavailable'));
  const w = mount(ProfileProgression, { global: { plugins: [pinia] } });
  await flushPromises();
  expect(w.get('[role=alert]').text()).toBe(pt.progression.failed);
  expect(w.findAll('.xp-badge')).toHaveLength(0);
  await w.get('button').trigger('click');
  await flushPromises();
  expect(w.findAll('.xp-badge')).toHaveLength(19);
  w.unmount();
});
test('session generation clears XP from the previous account', async () => {
  let resolve!: (value: typeof me) => void;
  vi.mocked(ProgressionService.get).mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const store = useProgressionStore();
  const request = store.load();
  useUserStore().user.generation = 'new-session';
  resolve(me);
  await request;
  expect(store.data).toBeUndefined();
});
test('admin obtains actual current medal, explicitly confirms, then rechecks state', async () => {
  vi.spyOn(ProgressionService, 'legacy')
    .mockResolvedValueOnce({ granted: false })
    .mockResolvedValueOnce({ granted: true });
  const change = vi.spyOn(ProgressionService, 'setLegacy').mockResolvedValue(undefined);
  const w = mount(AdminLegacyControl, {
    props: { accountId: uuid, accountName: 'Fixture' },
    global: { plugins: [pinia] },
  });
  expect(ProgressionService.legacy).not.toHaveBeenCalled();
  await w.get('button').trigger('click');
  await flushPromises();
  expect(w.text()).toContain(pt.progression.notGranted);
  await w.findAll('button')[1]!.trigger('click');
  expect(change).not.toHaveBeenCalled();
  expect(w.get('[role=group]').text()).toContain('Fixture');
  await w.get('[role=group] button').trigger('click');
  await flushPromises();
  expect(change).toHaveBeenCalledWith(uuid, true);
  expect(w.text()).toContain(pt.progression.granted);
  expect(w.text()).toContain(pt.progression.legacySaved);
  w.unmount();
});
test('only supported committed route identities can yield navigation actions', () => {
  expect(navigationForRoute({ name: 'profile', params: {} })).toEqual({ action: 'OPEN_PROFILE' });
  expect(navigationForRoute({ name: 'movie-discover', params: {} })).toEqual({
    action: 'OPEN_DISCOVER',
  });
  expect(navigationForRoute({ name: 'ranking-detail', params: { rankingId: uuid } })).toEqual({
    action: 'OPEN_COLLECTION',
    collection_id: uuid,
  });
  expect(
    navigationForRoute({ name: 'collection-film', params: { rankingId: uuid, entryId: uuid } }),
  ).toEqual({ action: 'OPEN_MOVIE_ENTRY', collection_id: uuid, entry_id: uuid });
  expect(
    navigationForRoute({
      name: 'collection-film',
      params: { rankingId: 'not-an-id', entryId: uuid },
    }),
  ).toBeUndefined();
  expect(
    navigationForRoute({ name: 'collection-settings', params: { rankingId: uuid } }),
  ).toBeUndefined();
});

test('a different admin session drops a previous account medal response', async () => {
  let finish!: (value: { granted: boolean }) => void;
  vi.spyOn(ProgressionService, 'legacy').mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  const w = mount(AdminLegacyControl, {
    props: { accountId: uuid, accountName: 'Fixture' },
    global: { plugins: [pinia] },
  });
  await w.get('button').trigger('click');
  useUserStore().user.generation = 'different-admin';
  finish({ granted: true });
  await flushPromises();
  expect(w.get('button').attributes('aria-expanded')).toBe('false');
  expect(w.text()).not.toContain(pt.progression.granted);
  w.unmount();
});
test('out-of-order navigation receipts do not regress XP', async () => {
  let first!: (value: typeof me) => void;
  const service = vi.spyOn(ProgressionService, 'navigate');
  service.mockReturnValueOnce(
    new Promise((resolve) => {
      first = resolve;
    }),
  );
  service.mockResolvedValueOnce({ ...me, total_xp: '12346.0' });
  const store = useProgressionStore();
  const a = store.navigate({ action: 'OPEN_PROFILE' });
  const b = store.navigate({ action: 'OPEN_DISCOVER' });
  await b;
  first({ ...me, total_xp: '12346.1' });
  await a;
  expect(store.data?.total_xp).toBe('12346.1');
  service.mockResolvedValueOnce({ ...me, total_xp: '12345.9' });
  await store.navigate({ action: 'OPEN_PROFILE' });
  expect(store.data?.total_xp).toBe('12346.1');
});
test('a profile refresh retains the last verified level instead of flashing an empty panel', async () => {
  const store = useProgressionStore();
  await store.load();
  let fail!: (error: Error) => void;
  vi.mocked(ProgressionService.get).mockReturnValueOnce(
    new Promise((_resolve, reject) => {
      fail = reject;
    }),
  );
  const w = mount(ProfileProgression, { global: { plugins: [pinia] } });
  expect(w.get('[role=progressbar]').exists()).toBe(true);
  fail(new Error('temporary fixture outage'));
  await flushPromises();
  expect(w.get('[role=alert]').text()).toContain(pt.progression.refreshFailed);
  expect(w.findAll('.xp-badge')).toHaveLength(19);
  w.unmount();
});
