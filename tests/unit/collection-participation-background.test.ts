import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { reactive } from 'vue';
import { expect, test, vi } from 'vitest';
import en from '../../i18n/locales/en';
import Participants from '../../src/modules/ranking/components/CollectionRoundParticipants.vue';
const kit = vi.hoisted(() => ({ participants: vi.fn(), user: null as any }));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => kit.user }));
vi.mock('../../src/modules/ranking/services/CollectionRoundReviewsService', () => ({
  default: kit,
}));
const scope = {
  rankingId: '11111111-1111-4111-8111-111111111111',
  entryId: '22222222-2222-4222-8222-222222222222',
  roundId: '33333333-3333-4333-8333-333333333333',
};
const alice = {
  public_code: '44444444-4444-4444-8444-444444444444',
  display_name: 'Alice',
  deleted: false,
  own: false,
};
const bob = {
  public_code: '55555555-5555-4555-8555-555555555555',
  display_name: 'Bob',
  deleted: false,
  own: false,
};
const snapshot = { round_id: scope.roundId, revealed: false, items: [alice], total: 1 };

test('refresh preserves confirmed participant while pending; next snapshot shows both', async () => {
  kit.user = reactive({ user: { generation: 'a', isLoged: true } });
  kit.participants.mockReset().mockResolvedValue(snapshot);
  const w = mount(Participants, {
    props: { scope, revision: 0 },
    global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })] },
  });
  await flushPromises();
  expect(w.text()).toContain('Alice');
  const pending = Promise.withResolvers<typeof snapshot>();
  kit.participants.mockReturnValueOnce(pending.promise);
  await w.setProps({ revision: 1 });
  expect(w.text()).toContain('Alice');
  pending.resolve({ ...snapshot, items: [alice, bob], total: 2 });
  await flushPromises();
  expect(w.text()).toContain('Bob');
  const stale = Promise.withResolvers<typeof snapshot>();
  kit.participants.mockReturnValueOnce(stale.promise);
  await w.setProps({ revision: 2 });
  kit.user.user.isLoged = false;
  stale.resolve(snapshot);
  await flushPromises();
  expect(w.text()).not.toContain('Alice');
  expect(w.text()).not.toContain('Bob');
  w.unmount();
});
