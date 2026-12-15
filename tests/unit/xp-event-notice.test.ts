import { flushPromises, mount } from '@vue/test-utils';
import { reactive } from 'vue';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import XpEventNotice from '../../src/modules/progression/components/XpEventNotice.vue';
import {
  localXpInstant,
  readXpSchedule,
} from '../../src/modules/progression/utils/xpEventContract';

const fake = vi.hoisted(() => ({
  active: vi.fn(),
  user: { id: 'one', generation: 'g1', isLoged: true },
}));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => reactive({ user: fake.user }) }));
vi.mock('../../src/modules/progression/services/XpEventService', () => ({
  XpEventService: { active: fake.active },
}));
const event = {
  id: '28a4a317-4772-4f87-9ee2-60b4c68311bb',
  title: 'Festival do Cinema',
  starts_at: '2027-01-01T22:00:00Z',
  ends_at: '2027-01-02T01:00:00Z',
  canceled_at: null,
};
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});
describe('XP event notice', () => {
  it('announces per account and event once in this browser across component remounts', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date('2027-01-02T00:30:00Z'));
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/', component: { template: '<div />' } }],
    });
    await router.push('/');
    const show = () => mount(XpEventNotice, { global: { plugins: [router] } });
    fake.active.mockResolvedValue(event);
    try {
      const first = show();
      await flushPromises();
      expect(first.text()).toContain('Festival do Cinema');
      expect(first.get('summary').text()).toBe('Como ganhar XP');
      first.unmount();
      const replay = show();
      await flushPromises();
      expect(replay.find('.xp-event-notice').exists()).toBe(false);
      replay.unmount();
      fake.user.id = 'two';
      fake.user.generation = 'g2';
      const other = show();
      await flushPromises();
      expect(other.text()).toContain('Festival do Cinema');
      other.unmount();
    } finally {
      fake.user.id = 'one';
      fake.user.generation = 'g1';
    }
  });

  it('projects local dates to UTC and rejects rollover instead of silently scheduling', () => {
    const local = '2027-01-02T00:00';
    expect(localXpInstant(local)).toBe(new Date(local).toISOString());
    expect(localXpInstant('2027-02-29T11:00')).toBeUndefined();
    expect(
      readXpSchedule({ title: 'Evento', starts_at: event.ends_at, ends_at: event.starts_at }),
    ).toBeUndefined();
  });
});
