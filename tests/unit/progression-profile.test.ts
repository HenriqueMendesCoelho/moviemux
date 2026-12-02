import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { useUserStore } from '../../src/core/stores/UserStore';
import { ProgressionService } from '../../src/modules/progression/services/ProgressionService';
import { useProgressionStore } from '../../src/modules/progression/utils/progressionStore';
import { readFileSync } from 'node:fs';
import * as artworkLoader from '../../src/modules/progression/utils/badgeArtwork';
import type { BadgeArtwork } from '../../src/modules/progression/utils/badgeArtwork';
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
const badgeArtwork: BadgeArtwork[] = milestones.map((level) =>
  JSON.parse(readFileSync(`public/level-badge-art/${level}.json`, 'utf8')),
);
let pinia: ReturnType<typeof createPinia>;
beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  const session = useUserStore();
  session.user.generation = 'fixture';
  session.user.isLoged = true;
  vi.spyOn(ProgressionService, 'get').mockResolvedValue(me);
  vi.spyOn(artworkLoader, 'loadBadgeArtwork').mockImplementation(async (level) =>
    badgeArtwork.find((item) => item.milestone === level),
  );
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
  expect(w.get('.xp-gallery-toggle').attributes('aria-expanded')).toBe('false');
  expect(w.get('.xp-gallery-toggle').attributes('aria-controls')).toBe('xp-gallery-content');
  expect(w.find('.xp-gallery-content').exists()).toBe(false);
  expect(w.find('.xp-legacy').exists()).toBe(false);
  expect(w.findAll('.xp-badge')).toHaveLength(0);
  expect(w.get('.xp-current-badge').exists()).toBe(true);
  expect(artworkLoader.loadBadgeArtwork).toHaveBeenCalledExactlyOnceWith(90);
  await w.get('.xp-gallery-toggle').trigger('click');
  await flushPromises();
  expect(w.get('.xp-gallery-toggle').attributes('aria-expanded')).toBe('true');
  expect(w.findAll('.xp-badge')).toHaveLength(19);
  expect(w.findAll('.xp-badge.xp-earned')).toHaveLength(9);
  expect(w.findAll('.xp-badge.xp-locked')).toHaveLength(10);
  expect(w.findAll('.xp-badge.xp-earned .xp-real-art')).toHaveLength(9);
  const locked = w.findAll('.xp-badge.xp-locked');
  expect(new Set(locked.map((tile) => tile.get('.xp-mystery').html())).size).toBe(1);
  for (const tile of locked) {
    expect(tile.find('.xp-real-art').exists()).toBe(false);
    expect(tile.find('.xp-badge-name').exists()).toBe(false);
    expect(tile.find('[title], [alt]').exists()).toBe(false);
    expect(tile.text()).toContain(pt.progression.locked);
  }
  expect(vi.mocked(artworkLoader.loadBadgeArtwork).mock.calls.map(([level]) => level)).toEqual([
    90,
    ...milestones.filter((level) => level < 90),
  ]);
  expect(w.get('.xp-legacy').text()).toContain(pt.progression.earned);
  expect(w.get('.xp-legacy').classes()).toContain('xp-earned');
  expect(w.text()).toContain('12.345,6');
  expect(w.findAll('svg[aria-hidden=true]').length).toBeGreaterThan(20);
  vi.mocked(artworkLoader.loadBadgeArtwork).mockClear();
  await w.get('.xp-gallery-toggle').trigger('click');
  expect(w.get('.xp-gallery-toggle').attributes('aria-expanded')).toBe('false');
  expect(w.find('.xp-gallery-content').exists()).toBe(false);
  expect(w.find('.xp-badge').exists()).toBe(false);
  expect(w.find('.xp-legacy').exists()).toBe(false);
  expect(w.get('.xp-current-badge').exists()).toBe(true);
  expect(artworkLoader.loadBadgeArtwork).not.toHaveBeenCalled();
  await w.get('.xp-gallery-toggle').trigger('click');
  await flushPromises();
  expect(w.findAll('.xp-badge')).toHaveLength(19);
  expect(artworkLoader.loadBadgeArtwork).not.toHaveBeenCalled();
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
  expect(w.get('.xp-gallery-toggle').attributes('aria-expanded')).toBe('false');
  expect(w.findAll('.xp-badge')).toHaveLength(0);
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
  const actor = useUserStore();
  actor.user.id = '614c1002-3cac-4be4-8bb6-6ff252cfe345';
  actor.user.roles = ['ADM'];
  vi.spyOn(ProgressionService, 'legacy')
    .mockResolvedValueOnce({ granted: false })
    .mockResolvedValueOnce({ granted: true });
  const change = vi.spyOn(ProgressionService, 'setLegacy').mockResolvedValue(undefined);
  const w = mount(AdminLegacyControl, {
    props: { accountId: uuid, accountName: 'Fixture' },
    global: { plugins: [pinia] },
  });
  expect(ProgressionService.legacy).not.toHaveBeenCalled();
  await w.get('.mm-admin-medal-trigger').trigger('click');
  await flushPromises();
  expect(w.text()).toContain(pt.progression.notGranted);
  await w.get('input[type=search]').setValue('not-a-medal');
  expect(w.text()).toContain(pt.progression.medalEmpty);
  expect(w.find('.mm-admin-medal-item').exists()).toBe(false);
  await w.get('input[type=search]').setValue('legacy');
  await w.get('.mm-admin-medal-change').trigger('click');
  expect(change).not.toHaveBeenCalled();
  expect(w.get('[role=group]').text()).toContain('Fixture');
  await w.get('[role=group] button:not(.mm-admin-medal-confirm)').trigger('click');
  expect(change).not.toHaveBeenCalled();
  await w.get('.mm-admin-medal-change').trigger('click');
  await w.get('.mm-admin-medal-confirm').trigger('click');
  await flushPromises();
  expect(change).toHaveBeenCalledWith(uuid, true);
  expect(w.text()).toContain(pt.progression.granted);
  expect(w.text()).toContain(pt.progression.legacySaved);
  w.unmount();
});
test('busy admin medal trigger remains focusable but does not open or read', async () => {
  const actor = useUserStore();
  actor.user.id = '614c1002-3cac-4be4-8bb6-6ff252cfe345';
  actor.user.roles = ['ADM'];
  const read = vi.spyOn(ProgressionService, 'legacy');
  const w = mount(AdminLegacyControl, {
    props: { accountId: uuid, accountName: 'Fixture', disabled: true },
    global: { plugins: [pinia] },
  });
  const trigger = w.get('.mm-admin-medal-trigger');
  expect(trigger.attributes('aria-disabled')).toBe('true');
  expect((trigger.element as HTMLButtonElement).disabled).toBe(false);
  await trigger.trigger('click');
  expect(trigger.attributes('aria-expanded')).toBe('false');
  expect(read).not.toHaveBeenCalled();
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
  const actor = useUserStore();
  actor.user.id = '614c1002-3cac-4be4-8bb6-6ff252cfe345';
  actor.user.roles = ['ADM'];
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
  await w.get('.mm-admin-medal-trigger').trigger('click');
  useUserStore().user.generation = 'different-admin';
  finish({ granted: true });
  await flushPromises();
  expect(w.get('.mm-admin-medal-trigger').attributes('aria-expanded')).toBe('false');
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
  expect(w.get('.xp-gallery-toggle').attributes('aria-expanded')).toBe('false');
  expect(w.findAll('.xp-badge')).toHaveLength(0);
  w.unmount();
});

test('a beginning account never requests artwork and all future badges remain identical mysteries', async () => {
  vi.mocked(ProgressionService.get).mockResolvedValueOnce({
    ...me,
    level: 1,
    highest_level_badge: null,
  });
  const w = mount(ProfileProgression, { global: { plugins: [pinia] } });
  await flushPromises();
  expect(artworkLoader.loadBadgeArtwork).not.toHaveBeenCalled();
  expect(w.findAll('.xp-badge')).toHaveLength(0);
  await w.get('.xp-gallery-toggle').trigger('click');
  await flushPromises();
  expect(artworkLoader.loadBadgeArtwork).not.toHaveBeenCalled();
  expect(w.findAll('.xp-badge.xp-locked .xp-mystery')).toHaveLength(19);
  expect(w.findAll('.xp-badge .xp-real-art')).toHaveLength(0);
  expect(w.findAll('.xp-badge .xp-badge-name')).toHaveLength(0);
  w.unmount();
});

test('newly earned milestone alone unlocks its artwork; future levels remain unrequested', async () => {
  const w = mount(ProfileProgression, { global: { plugins: [pinia] } });
  await flushPromises();
  await w.get('.xp-gallery-toggle').trigger('click');
  await flushPromises();
  vi.mocked(artworkLoader.loadBadgeArtwork).mockClear();
  vi.mocked(ProgressionService.get).mockResolvedValueOnce({
    ...me,
    level: 100,
    highest_level_badge: 100,
  });
  await useProgressionStore().load();
  await flushPromises();
  expect(artworkLoader.loadBadgeArtwork).toHaveBeenCalledOnce();
  expect(artworkLoader.loadBadgeArtwork).toHaveBeenCalledWith(100);
  expect(w.findAll('.xp-badge.xp-earned .xp-real-art')).toHaveLength(10);
  expect(w.findAll('.xp-badge.xp-locked .xp-mystery')).toHaveLength(9);
  w.unmount();
});

test('late artwork from previous account never reveals a locked milestone', async () => {
  let finish!: (value: BadgeArtwork | undefined) => void;
  vi.mocked(artworkLoader.loadBadgeArtwork).mockImplementation((level) =>
    level === 90
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : Promise.resolve(badgeArtwork.find((item) => item.milestone === level)),
  );
  const w = mount(ProfileProgression, { global: { plugins: [pinia] } });
  await flushPromises();
  await w.get('.xp-gallery-toggle').trigger('click');
  useUserStore().user.generation = 'next-account';
  vi.mocked(ProgressionService.get).mockResolvedValueOnce({
    ...me,
    level: 1,
    highest_level_badge: null,
  });
  await useProgressionStore().load();
  finish(badgeArtwork.find((item) => item.milestone === 90));
  await flushPromises();
  expect(w.get('.xp-gallery-toggle').attributes('aria-expanded')).toBe('false');
  expect(w.find('.xp-gallery-content').exists()).toBe(false);
  expect(w.find('.xp-current-badge').exists()).toBe(false);
  await w.get('.xp-gallery-toggle').trigger('click');
  await flushPromises();
  expect(w.findAll('.xp-badge.xp-locked .xp-mystery')).toHaveLength(19);
  expect(w.findAll('.xp-badge .xp-real-art')).toHaveLength(0);
  w.unmount();
});

test('ungranted Legacy special achievement stays mysterious until an authoritative grant', async () => {
  vi.mocked(ProgressionService.get).mockResolvedValueOnce({ ...me, legacy_badge: false });
  const w = mount(ProfileProgression, { global: { plugins: [pinia] } });
  await flushPromises();
  expect(w.find('.xp-legacy').exists()).toBe(false);
  await w.get('.xp-gallery-toggle').trigger('click');
  await flushPromises();
  let card = w.get('.xp-legacy');
  expect(card.find('.xp-mystery').exists()).toBe(true);
  expect(card.find('.xp-legacy-art').exists()).toBe(false);
  expect(card.text()).not.toContain(pt.progression.legacy);
  expect(card.text()).not.toContain(pt.progression.legacyDescription);
  expect(card.text()).toBe(pt.progression.locked);
  vi.mocked(ProgressionService.get).mockResolvedValueOnce(me);
  await useProgressionStore().load();
  await flushPromises();
  card = w.get('.xp-legacy');
  expect(card.find('.xp-legacy-art').exists()).toBe(true);
  expect(card.find('.xp-mystery').exists()).toBe(false);
  expect(card.text()).toContain(pt.progression.legacy);
  vi.mocked(ProgressionService.get).mockResolvedValueOnce({ ...me, legacy_badge: false });
  await useProgressionStore().load();
  await flushPromises();
  expect(w.get('.xp-legacy').text()).toBe(pt.progression.locked);
  w.unmount();
});

test('manual medal manager cannot open without authorized admin and valid target', async () => {
  const actor = useUserStore();
  actor.user.id = '614c1002-3cac-4be4-8bb6-6ff252cfe345';
  actor.user.roles = ['USER'];
  const read = vi.spyOn(ProgressionService, 'legacy').mockResolvedValue({ granted: false });
  const w = mount(AdminLegacyControl, {
    props: { accountId: uuid, accountName: 'Fixture' },
    global: { plugins: [pinia] },
  });
  expect(w.find('.mm-admin-medal-trigger').exists()).toBe(false);
  expect(read).not.toHaveBeenCalled();
  actor.user.roles = ['ADM'];
  await flushPromises();
  await w.get('.mm-admin-medal-trigger').trigger('click');
  await flushPromises();
  expect(read).toHaveBeenCalledTimes(1);
  actor.user.roles = ['USER'];
  await flushPromises();
  expect(w.find('.mm-admin-medal-dialog').exists()).toBe(false);
  expect(w.find('.mm-admin-medal-trigger').exists()).toBe(false);
  w.unmount();
});
test('uncertain medal write or mismatching authoritative receipt requires fresh status before another write', async () => {
  const actor = useUserStore();
  actor.user.id = '614c1002-3cac-4be4-8bb6-6ff252cfe345';
  actor.user.roles = ['ADM'];
  vi.spyOn(ProgressionService, 'legacy')
    .mockResolvedValueOnce({ granted: false })
    .mockResolvedValueOnce({ granted: false })
    .mockResolvedValueOnce({ granted: true });
  const mutate = vi.spyOn(ProgressionService, 'setLegacy').mockResolvedValue(undefined);
  const w = mount(AdminLegacyControl, {
    props: { accountId: uuid, accountName: 'Fixture' },
    global: { plugins: [pinia] },
  });
  await w.get('.mm-admin-medal-trigger').trigger('click');
  await flushPromises();
  await w.get('.mm-admin-medal-change').trigger('click');
  await w.get('.mm-admin-medal-confirm').trigger('click');
  await flushPromises();
  expect(w.find('.mm-admin-medal-change').exists()).toBe(false);
  expect(w.get('[role=alert]').text()).toContain(pt.progression.legacyFailed);
  expect(mutate).toHaveBeenCalledTimes(1);
  await w.get('.mm-admin-medal-item button').trigger('click');
  await flushPromises();
  expect(w.get('.mm-admin-medal-change').text()).toBe(pt.progression.revoke);
  w.unmount();
});
