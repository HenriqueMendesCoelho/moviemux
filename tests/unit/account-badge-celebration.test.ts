import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { useUserStore } from '../../src/core/stores/UserStore';
import { ProgressionService } from '../../src/modules/progression/services/ProgressionService';
import {
  readProgression,
  type Progression,
} from '../../src/modules/progression/utils/progressionContract';
import { useProgressionStore } from '../../src/modules/progression/utils/progressionStore';
import AccountBadgeCelebration from '../../src/modules/progression/components/AccountBadgeCelebration.vue';
const mock = vi.hoisted(() => ({ loadArtwork: vi.fn() }));
vi.mock('../../src/modules/progression/utils/badgeArtwork', async (original) => ({
  ...(await original<object>()),
  loadBadgeArtwork: mock.loadArtwork,
}));
const earned: Progression = {
  policy_version: 'xp-v1',
  level: 93,
  total_xp: '12345.6',
  xp_into_level: '13.5',
  xp_to_next_level: '86.5',
  highest_level_badge: 90,
  legacy_badge: true,
  acknowledged_level_badge: null,
  acknowledged_legacy_badge: false,
};
const credited: Progression = {
  ...earned,
  acknowledged_level_badge: 90,
  acknowledged_legacy_badge: true,
};
let pinia: ReturnType<typeof createPinia>;
let wrapper: VueWrapper | undefined;
function mountCelebration() {
  wrapper = mount(AccountBadgeCelebration, {
    global: { plugins: [pinia] },
    attachTo: document.body,
  });
  return wrapper;
}
beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  const session = useUserStore();
  session.user.id = 'own';
  session.user.generation = 'scope-a';
  session.user.isLoged = true;
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.spyOn(ProgressionService, 'get').mockResolvedValue(earned);
  vi.spyOn(ProgressionService, 'acknowledge').mockResolvedValue(credited);
  mock.loadArtwork.mockReset().mockResolvedValue({
    milestone: 90,
    name: 'trophy',
    primary: '#D5B458',
    shine: '#F5E8B6',
    shadow: '#62431E',
    field: '#271D11',
    silhouette: 'shield',
    motif: 'M30 40 50 90',
  });
});
afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.restoreAllMocks();
});
test('only a complete valid acknowledgement pair enables celebration', () => {
  expect(readProgression(earned)).toEqual(earned);
  expect(readProgression({ ...earned, acknowledged_level_badge: 100 })).toBeUndefined();
  expect(readProgression({ ...earned, acknowledged_legacy_badge: 'false' })).toBeUndefined();
  const old = { ...earned };
  delete old.acknowledged_level_badge;
  delete old.acknowledged_legacy_badge;
  expect(readProgression(old)).toEqual(old);
});
test('single celebration batches highest and Legacy and acknowledges only on explicit dismissal', async () => {
  const w = mountCelebration();
  await flushPromises();
  expect(w.get('dialog').element.open).toBe(true);
  expect(w.findAll('[role=img]')).toHaveLength(2);
  expect(mock.loadArtwork).toHaveBeenCalledExactlyOnceWith(90);
  expect(ProgressionService.acknowledge).not.toHaveBeenCalled();
  await w.get('.mm-celebration-content button').trigger('click');
  await flushPromises();
  expect(ProgressionService.acknowledge).toHaveBeenCalledExactlyOnceWith({
    highest_level_badge: 90,
    legacy_badge: true,
  });
  expect(w.get('dialog').element.open).toBe(false);
  expect(useProgressionStore().pendingBadge).toBeUndefined();
  await useProgressionStore().refresh();
  await flushPromises();
  expect(w.get('dialog').element.open).toBe(false);
  expect(ProgressionService.acknowledge).toHaveBeenCalledTimes(1);
});
test('failed durable acknowledgement does not trap or replay in same generation', async () => {
  vi.mocked(ProgressionService.acknowledge).mockRejectedValueOnce(new Error('offline'));
  const w = mountCelebration();
  await flushPromises();
  expect(w.get('dialog').element.open).toBe(true);
  await w.get('.mm-celebration-content button').trigger('click');
  await flushPromises();
  expect(w.get('dialog').element.open).toBe(false);
  expect(useProgressionStore().pendingBadge).toBeUndefined();
  await useProgressionStore().refresh();
  await flushPromises();
  expect(w.get('dialog').element.open).toBe(false);
  useUserStore().user.generation = 'scope-b';
  await flushPromises();
  expect(w.get('dialog').element.open).toBe(true);
});
test('unmounted before explicit dismissal leaves durable eligibility and does not acknowledge', async () => {
  const w = mountCelebration();
  await flushPromises();
  expect(w.get('dialog').element.open).toBe(true);
  w.unmount();
  wrapper = undefined;
  expect(ProgressionService.acknowledge).not.toHaveBeenCalled();
  useUserStore().user.generation = 'scope-b';
  const next = mountCelebration();
  await flushPromises();
  expect(next.get('dialog').element.open).toBe(true);
});
test('old server has no acknowledgement fields and never requests achievement artwork', async () => {
  const old = { ...earned };
  delete old.acknowledged_level_badge;
  delete old.acknowledged_legacy_badge;
  vi.mocked(ProgressionService.get).mockResolvedValueOnce(old);
  const w = mountCelebration();
  await flushPromises();
  expect(w.get('dialog').element.open).toBe(false);
  expect(mock.loadArtwork).not.toHaveBeenCalled();
});
test('late previous account acknowledgement cannot contaminate another generation', async () => {
  let finish!: (value: Progression) => void;
  vi.mocked(ProgressionService.acknowledge).mockReturnValueOnce(
    new Promise((yes) => {
      finish = yes;
    }),
  );
  const store = useProgressionStore();
  await store.load();
  const request = store.dismissBadge({ highest_level_badge: 90, legacy_badge: true });
  useUserStore().user.generation = 'scope-b';
  useUserStore().user.id = 'second';
  vi.mocked(ProgressionService.get).mockResolvedValueOnce({
    ...earned,
    level: 1,
    highest_level_badge: null,
    legacy_badge: false,
  });
  await store.load();
  finish(credited);
  await request;
  expect(store.data?.highest_level_badge).toBeNull();
  expect(store.data?.acknowledged_level_badge).toBeNull();
  expect(store.acknowledging).toBe(false);
});
test('durable acknowledgement remains monotonic after older GET and nav receipts', async () => {
  const store = useProgressionStore();
  await store.load();
  await store.dismissBadge({ highest_level_badge: 90, legacy_badge: true });
  await store.refresh();
  expect(store.data?.acknowledged_level_badge).toBe(90);
  expect(store.data?.acknowledged_legacy_badge).toBe(true);
  vi.spyOn(ProgressionService, 'navigate').mockResolvedValueOnce({
    ...earned,
    level: 100,
    highest_level_badge: 100,
    total_xp: '14000.0',
  });
  await store.navigate({ action: 'OPEN_PROFILE' });
  expect(store.pendingBadge).toEqual({ highest_level_badge: 100, legacy_badge: false });
});
