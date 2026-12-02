import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { useUserStore } from '../../src/core/stores/UserStore';
import { ProgressionService } from '../../src/modules/progression/services/ProgressionService';
import { useProgressionStore } from '../../src/modules/progression/utils/progressionStore';
import AccountIdentityBadges from '../../src/modules/progression/components/AccountIdentityBadges.vue';
import SelfIdentityBadges from '../../src/modules/progression/components/SelfIdentityBadges.vue';
import pt from '../../i18n/locales/pt-BR';
const art = {
  milestone: 90,
  name: 'trophy',
  primary: '#D5B458',
  shine: '#F5E8B6',
  shadow: '#62431E',
  field: '#271D11',
  silhouette: 'shield',
  motif: 'M30 40 50 90',
} as const;
const mock = vi.hoisted(() => ({ loadArtwork: vi.fn() }));
vi.mock('../../src/modules/progression/utils/badgeArtwork', async (original) => ({
  ...(await original<object>()),
  loadBadgeArtwork: mock.loadArtwork,
}));
const me = {
  policy_version: 'xp-v1' as const,
  level: 93,
  total_xp: '12345.6',
  xp_into_level: '13.5',
  xp_to_next_level: '86.5',
  highest_level_badge: 90 as const,
  legacy_badge: true,
};
let pinia: ReturnType<typeof createPinia>;
beforeEach(() => {
  pinia = createPinia();
  setActivePinia(pinia);
  const session = useUserStore();
  session.user.id = 'own-id';
  session.user.name = 'Long account name';
  session.user.generation = 'fixture';
  session.user.isLoged = true;
  vi.spyOn(ProgressionService, 'get').mockResolvedValue(me);
  mock.loadArtwork.mockReset().mockResolvedValue(art);
});
afterEach(() => vi.restoreAllMocks());
test('compact earned badges render independently and never show locked icons', async () => {
  const w = mount(AccountIdentityBadges, {
    props: { badge: { highest_level_badge: 90, legacy_badge: true } },
  });
  await flushPromises();
  expect(mock.loadArtwork).toHaveBeenCalledExactlyOnceWith(90);
  const badges = w.findAll('[role=img]');
  expect(badges).toHaveLength(2);
  expect(badges[0]!.attributes('aria-label')).toContain(pt.progression.badges.trophy);
  expect(badges[1]!.attributes('aria-label')).toBe(pt.progression.legacy);
  expect(w.findAll('svg[aria-hidden=true]')).toHaveLength(2);
  expect(w.findAll('.mm-legacy-medal-compact')).toHaveLength(1);
  expect(w.get('.mm-legacy-medal-compact').find('text').exists()).toBe(false);
  await w.setProps({ badge: { highest_level_badge: null, legacy_badge: true } });
  expect(w.findAll('[role=img]')).toHaveLength(1);
  await w.setProps({ badge: null });
  expect(w.find('.mm-identity-badges').exists()).toBe(false);
  w.unmount();
});
test('stale art cannot restore a badge after the projected identity is redacted', async () => {
  let resolve!: (value: typeof art) => void;
  mock.loadArtwork.mockReturnValueOnce(
    new Promise((yes) => {
      resolve = yes;
    }),
  );
  const w = mount(AccountIdentityBadges, {
    props: { badge: { highest_level_badge: 90, legacy_badge: false } },
  });
  await w.setProps({ badge: null });
  resolve(art);
  await flushPromises();
  expect(w.find('[role=img]').exists()).toBe(false);
  w.unmount();
});
test('self surfaces share one scoped read and do not award navigation XP', async () => {
  const navigate = vi.spyOn(ProgressionService, 'navigate');
  let resolve!: (value: typeof me) => void;
  vi.mocked(ProgressionService.get).mockReturnValueOnce(
    new Promise((yes) => {
      resolve = yes;
    }),
  );
  const a = mount(SelfIdentityBadges, { global: { plugins: [pinia] } });
  const b = mount(SelfIdentityBadges, { props: { showName: true }, global: { plugins: [pinia] } });
  expect(ProgressionService.get).toHaveBeenCalledTimes(1);
  expect(a.find('[role=img]').exists()).toBe(false);
  resolve(me);
  await flushPromises();
  expect(a.findAll('[role=img]')).toHaveLength(2);
  expect(b.text()).toContain('Long account name');
  expect(navigate).not.toHaveBeenCalled();
  const c = mount(SelfIdentityBadges, { global: { plugins: [pinia] } });
  await flushPromises();
  expect(ProgressionService.get).toHaveBeenCalledTimes(1);
  useUserStore().user.isLoged = false;
  await flushPromises();
  expect(a.find('[role=img]').exists()).toBe(false);
  expect(b.text()).not.toContain('Long account name');
  for (const w of [a, b, c]) w.unmount();
});
test('confirmed write refresh waits out prior GET and discards previous-account response', async () => {
  const store = useProgressionStore();
  let old!: (value: typeof me) => void;
  vi.mocked(ProgressionService.get).mockReturnValueOnce(
    new Promise((yes) => {
      old = yes;
    }),
  );
  const initial = store.ensure();
  const refresh = store.refresh();
  expect(ProgressionService.get).toHaveBeenCalledTimes(1);
  old(me);
  await Promise.all([initial, refresh]);
  expect(ProgressionService.get).toHaveBeenCalledTimes(2);
  expect(store.data?.highest_level_badge).toBe(90);
  let late!: (value: typeof me) => void;
  vi.mocked(ProgressionService.get).mockReturnValueOnce(
    new Promise((yes) => {
      late = yes;
    }),
  );
  const previous = store.load();
  useUserStore().user.id = 'second-account';
  useUserStore().user.generation = 'second-session';
  expect(store.data).toBeUndefined();
  late(me);
  await previous;
  expect(store.data).toBeUndefined();
});

test('earned Legacy tooltip is localized, teleported, focusable and dismissible, without native title', async () => {
  const w = mount(AccountIdentityBadges, {
    attachTo: document.body,
    props: { badge: { highest_level_badge: null, legacy_badge: true } },
  });
  const medal = w.get('[role=img]');
  expect(medal.attributes('title')).toBeUndefined();
  expect(medal.attributes('tabindex')).toBe('0');
  await medal.trigger('focus');
  await flushPromises();
  const panel = document.body.querySelector('[role=tooltip]');
  expect(panel?.textContent).toContain(pt.progression.legacyDescription);
  expect(panel?.classList.contains('mm-popup-surface')).toBe(true);
  expect(medal.attributes('aria-describedby')).toBe(panel?.id);
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await flushPromises();
  expect(document.body.querySelector('[role=tooltip]')).toBeNull();
  expect(medal.attributes('aria-describedby')).toBeUndefined();
  await medal.trigger('keydown', { key: 'Enter' });
  await flushPromises();
  expect(document.body.querySelector('[role=tooltip]')).not.toBeNull();
  await medal.trigger('blur');
  await flushPromises();
  expect(document.body.querySelector('[role=tooltip]')).toBeNull();
  w.unmount();
});

test('full artwork is deliberately retained only for large badge celebration', async () => {
  const wrapper = mount(AccountIdentityBadges, {
    props: { badge: { highest_level_badge: null, legacy_badge: true }, fullArtwork: true },
  });
  await flushPromises();
  expect(wrapper.find('.mm-legacy-medal-compact').exists()).toBe(false);
  expect(wrapper.get('svg').attributes('viewBox')).toBe('0 0 132 150');
  expect(wrapper.get('svg text').text()).toBe('LEGACY');
  wrapper.unmount();
});
