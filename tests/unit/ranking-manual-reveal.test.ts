import { flushPromises, mount } from '@vue/test-utils';
import { reactive } from 'vue';
import { beforeEach, expect, test, vi } from 'vitest';
const kit = vi.hoisted(() => ({
  reveal: vi.fn(),
  rounds: vi.fn(),
  user: {} as { generation: string; isLoged: boolean },
}));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => ({ user: kit.user }) }));
vi.mock('../../src/modules/ranking/services/RankingRoundService', () => ({
  default: { reveal: kit.reveal },
}));
vi.mock('../../src/modules/ranking/services/CollectionLibraryService', () => ({
  default: { rounds: kit.rounds },
}));
import Panel from '../../src/modules/ranking/components/RankingManualReveal.vue';
const scope = {
  rankingId: '11111111-1111-4111-8111-111111111111',
  entryId: '22222222-2222-4222-8222-222222222222',
  roundId: '33333333-3333-4333-8333-333333333333',
};
const mountPanel = (eligible = true) =>
  mount(Panel, {
    props: { scope, roundNumber: 2, eligible, hidden: true, blocked: false },
    global: {
      stubs: {
        BaseConfirmDialog: {
          template: '<button data-confirm @click="$emit(\'ok\')">Confirm</button>',
          methods: { show() {} },
        },
      },
    },
  });
beforeEach(() => {
  vi.resetAllMocks();
  kit.user = reactive({ generation: '1', isLoged: true });
  kit.reveal.mockResolvedValue({ round_id: scope.roundId, round_number: 2, revealed: true });
});
test('only explicit eligible hidden action with confirmation writes, then emits scoped reveal', async () => {
  const w = mountPanel();
  expect(kit.reveal).not.toHaveBeenCalled();
  await w.get('.mm-reveal-action').trigger('click');
  expect(kit.reveal).not.toHaveBeenCalled();
  await w.get('[data-confirm]').trigger('click');
  await flushPromises();
  expect(kit.reveal).toHaveBeenCalledExactlyOnceWith(scope, 2);
  expect(w.emitted('revealed')).toEqual([[scope]]);
  w.unmount();
});
test('revocation before confirming and ineligible initial state never writes', async () => {
  const w = mountPanel(false);
  expect(w.find('.mm-reveal-action').exists()).toBe(false);
  await w.setProps({ eligible: true });
  await w.get('.mm-reveal-action').trigger('click');
  await w.setProps({ eligible: false });
  await flushPromises();
  expect(kit.reveal).not.toHaveBeenCalled();
  expect(w.find('.mm-reveal-action').exists()).toBe(false);
  w.unmount();
});
test('unconfirmed operation does not retry without reconciliation, and confirms actual revealed state', async () => {
  kit.reveal.mockRejectedValueOnce(new Error('lost receipt'));
  kit.rounds.mockResolvedValueOnce({
    items: [{ round_id: scope.roundId, number: 2, revealed: true, can_reveal: false }],
  });
  const w = mountPanel();
  await w.get('.mm-reveal-action').trigger('click');
  await w.get('[data-confirm]').trigger('click');
  await flushPromises();
  expect(w.find('.mm-reveal-action').exists()).toBe(false);
  expect(w.emitted('revealed')).toBeUndefined();
  await w.get('.mm-manual-reveal button').trigger('click');
  await flushPromises();
  expect(kit.rounds).toHaveBeenCalledWith(
    scope.rankingId,
    scope.entryId,
    3,
    expect.any(AbortSignal),
  );
  expect(kit.reveal).toHaveBeenCalledTimes(1);
  expect(w.emitted('revealed')).toEqual([[scope]]);
  w.unmount();
});
test('logout invalidates pending result', async () => {
  let resolve!: () => void;
  kit.reveal.mockReturnValueOnce(
    new Promise<void>((r) => {
      resolve = r;
    }),
  );
  const w = mountPanel();
  await w.get('.mm-reveal-action').trigger('click');
  await w.get('[data-confirm]').trigger('click');
  kit.user.isLoged = false;
  resolve();
  await flushPromises();
  expect(w.emitted('revealed')).toBeUndefined();
  w.unmount();
});
