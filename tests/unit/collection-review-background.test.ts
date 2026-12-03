import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { reactive } from 'vue';
import { expect, test, vi } from 'vitest';
import en from '../../i18n/locales/en';
import Table from '../../src/modules/ranking/components/CollectionRoundReviewTable.vue';
const kit = vi.hoisted(() => ({ page: vi.fn(), user: null as any }));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => kit.user }));
vi.mock('../../src/modules/ranking/services/CollectionRoundReviewsService', () => ({
  default: kit,
}));
const scope = {
  rankingId: '11111111-1111-4111-8111-111111111111',
  entryId: '22222222-2222-4222-8222-222222222222',
  roundId: '33333333-3333-4333-8333-333333333333',
};
test('an already-loaded empty table retains empty geometry during background read and drops concealed rows', async () => {
  kit.user = reactive({ user: { generation: 'a', isLoged: true } });
  const empty = { round_id: scope.roundId, revealed: true, items: [], total: 0 };
  kit.page.mockResolvedValue(empty);
  const w = mount(Table, {
    props: { scope, revision: 0 },
    global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })] },
  });
  await flushPromises();
  const placeholder = w.get('.mm-empty').element;
  const pending = Promise.withResolvers<typeof empty>();
  kit.page.mockReturnValueOnce(pending.promise);
  await w.setProps({ revision: 1 });
  expect(w.get('.mm-empty').element).toBe(placeholder);
  expect(w.find('.mm-review-skeleton').exists()).toBe(false);
  pending.resolve(empty);
  await flushPromises();
  expect(w.get('.mm-empty').element).toBe(placeholder);
  kit.page.mockResolvedValueOnce({ ...empty, revealed: false });
  await w.setProps({ revision: 2 });
  await flushPromises();
  expect(w.emitted('concealed')).toEqual([[false]]);
  expect(w.find('.mm-rating-table').exists()).toBe(false);
  w.unmount();
});

function transportFailure(status?: number, data?: unknown, code?: string) {
  return { isAxiosError: true, code, ...(status ? { response: { status, data } } : {}) };
}
const revealedEmpty = { round_id: scope.roundId, revealed: true, items: [], total: 0 };
function mountTable() {
  kit.user = reactive({ user: { generation: 'a', isLoged: true } });
  kit.page.mockReset();
  return {
    global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })] },
    props: { scope, revision: 0 },
  };
}

test('first transport failure recovers same scope exactly once without manual refresh', async () => {
  const options = mountTable();
  kit.page.mockRejectedValueOnce(transportFailure(502, { message: 'API unavailable' }));
  kit.page.mockResolvedValueOnce(revealedEmpty);
  const w = mount(Table, options);
  await flushPromises();
  expect(w.find('.mm-review-skeleton').exists()).toBe(true);
  expect(w.find('[role="alert"]').exists()).toBe(false);
  await vi.waitFor(() => expect(w.find('.mm-empty').exists()).toBe(true), { timeout: 1500 });
  expect(kit.page).toHaveBeenCalledTimes(2);
  expect(kit.page.mock.calls[0].slice(0, 2)).toEqual(kit.page.mock.calls[1].slice(0, 2));
  w.unmount();
});

test('persistent failure stops after one retry; manual action remains available', async () => {
  const options = mountTable();
  kit.page.mockRejectedValue(transportFailure(undefined, undefined, 'ERR_NETWORK'));
  const w = mount(Table, options);
  await vi.waitFor(() => expect(w.find('[role="alert"]').exists()).toBe(true), { timeout: 1500 });
  expect(kit.page).toHaveBeenCalledTimes(2);
  kit.page.mockResolvedValueOnce(revealedEmpty);
  await w.get('[role="alert"] button').trigger('click');
  await flushPromises();
  expect(kit.page).toHaveBeenCalledTimes(3);
  expect(w.find('.mm-empty').exists()).toBe(true);
  w.unmount();
});

test.each([
  transportFailure(400),
  transportFailure(429),
  transportFailure(502, { message: 'Invalid review response' }),
  transportFailure(502, { statusMessage: 'Unexpected API redirect' }),
  new Error('Invalid review projection'),
])('does not retry nontransient/validation error %s', async (failure) => {
  const options = mountTable();
  kit.page.mockRejectedValueOnce(failure);
  const w = mount(Table, options);
  await flushPromises();
  expect(w.find('[role="alert"]').exists()).toBe(true);
  expect(kit.page).toHaveBeenCalledTimes(1);
  w.unmount();
});

test.each([401, 403, 404])(
  'denied initial scope %s clears and emits without retry',
  async (status) => {
    const options = mountTable();
    kit.page.mockRejectedValueOnce(transportFailure(status));
    const w = mount(Table, options);
    await flushPromises();
    expect(w.emitted('scopeLost')).toEqual([[status]]);
    expect(kit.page).toHaveBeenCalledTimes(1);
    w.unmount();
  },
);

test('scope change cancels scheduled transient retry and loses no new projection', async () => {
  const options = mountTable();
  const newerScope = { ...scope, roundId: '44444444-4444-4444-8444-444444444444' };
  kit.page.mockRejectedValueOnce(transportFailure(503));
  kit.page.mockResolvedValueOnce({ ...revealedEmpty, round_id: newerScope.roundId });
  const w = mount(Table, options);
  await flushPromises();
  await w.setProps({ scope: newerScope });
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(kit.page).toHaveBeenCalledTimes(2);
  expect(kit.page.mock.calls[1][0]).toEqual(newerScope);
  expect(w.find('.mm-empty').exists()).toBe(true);
  w.unmount();
});

test('unmount aborts scheduled retry', async () => {
  const options = mountTable();
  kit.page.mockRejectedValueOnce(transportFailure(504));
  const w = mount(Table, options);
  await flushPromises();
  w.unmount();
  await new Promise((resolve) => setTimeout(resolve, 500));
  expect(kit.page).toHaveBeenCalledTimes(1);
});

test('same-scope revision cancels unfinished first read without spending recovery', async () => {
  const options = mountTable();
  const pending = Promise.withResolvers<typeof revealedEmpty>();
  kit.page.mockReturnValueOnce(pending.promise);
  kit.page.mockRejectedValueOnce(transportFailure(502, { message: 'API unavailable' }));
  kit.page.mockResolvedValueOnce(revealedEmpty);
  const w = mount(Table, options);
  await flushPromises();
  const firstSignal = kit.page.mock.calls[0][2] as AbortSignal;
  expect(w.find('.mm-review-skeleton').exists()).toBe(true);
  await w.setProps({ revision: 1 });
  expect(firstSignal.aborted).toBe(true);
  await vi.waitFor(() => expect(w.find('.mm-empty').exists()).toBe(true), { timeout: 1500 });
  expect(kit.page).toHaveBeenCalledTimes(3);
  pending.resolve({ ...revealedEmpty, revealed: false });
  await flushPromises();
  expect(w.emitted('concealed')).toBeUndefined();
  expect(w.find('.mm-empty').exists()).toBe(true);
  w.unmount();
});

test('revision cancelling the retry delay does not spend the unused retry', async () => {
  const options = mountTable();
  kit.page.mockRejectedValueOnce(transportFailure(503));
  kit.page.mockRejectedValueOnce(transportFailure(503));
  kit.page.mockResolvedValueOnce(revealedEmpty);
  const w = mount(Table, options);
  await flushPromises();
  expect(kit.page).toHaveBeenCalledTimes(1);
  await w.setProps({ revision: 1 });
  await vi.waitFor(() => expect(w.find('.mm-empty').exists()).toBe(true), { timeout: 1500 });
  expect(kit.page).toHaveBeenCalledTimes(3);
  w.unmount();
});

test('a dispatched retry remains spent when a revision supersedes it', async () => {
  const options = mountTable();
  const retry = Promise.withResolvers<typeof revealedEmpty>();
  kit.page.mockRejectedValueOnce(transportFailure(503));
  kit.page.mockReturnValueOnce(retry.promise);
  kit.page.mockRejectedValueOnce(transportFailure(503));
  const w = mount(Table, options);
  await vi.waitFor(() => expect(kit.page).toHaveBeenCalledTimes(2), { timeout: 1500 });
  await w.setProps({ revision: 1 });
  await flushPromises();
  expect(w.find('[role="alert"]').exists()).toBe(true);
  retry.resolve(revealedEmpty);
  await flushPromises();
  expect(w.find('[role="alert"]').exists()).toBe(true);
  expect(kit.page).toHaveBeenCalledTimes(3);
  w.unmount();
});

test('after a terminal validation error, manual refresh does not reopen automatic recovery', async () => {
  const options = mountTable();
  kit.page.mockRejectedValueOnce(new Error('Invalid review projection'));
  kit.page.mockRejectedValueOnce(transportFailure(503));
  const w = mount(Table, options);
  await flushPromises();
  await w.get('[role="alert"] button').trigger('click');
  await flushPromises();
  expect(w.find('[role="alert"]').exists()).toBe(true);
  expect(kit.page).toHaveBeenCalledTimes(2);
  w.unmount();
});
