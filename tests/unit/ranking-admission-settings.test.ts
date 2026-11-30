import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { reactive } from 'vue';
import { beforeEach, afterEach, expect, test, vi } from 'vitest';
import en from '../../i18n/locales/en';
import pt from '../../i18n/locales/pt-BR';
const mocks = vi.hoisted(() => ({
  user: null as any,
  settings: vi.fn(),
  save: vi.fn(),
  waitlist: vi.fn(),
  decide: vi.fn(),
}));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => mocks.user }));
vi.mock('../../src/modules/ranking/services/RankingAdmissionService', () => ({ default: mocks }));
import Settings from '../../src/modules/ranking/components/RankingAdmissionSettings.vue';
const id = '11111111-1111-4111-8111-111111111111';
const other = '22222222-2222-4222-8222-222222222222';
const request = {
  request_id: other,
  display_name: 'Synthetic <member>',
  requested_at: '2026-11-30T00:00:00Z',
};
const policy = { admission: 'APPROVAL', pending_count: 1 };
let w: VueWrapper | undefined;
beforeEach(() => {
  vi.resetAllMocks();
  mocks.user = reactive({ user: { isLoged: true, generation: 1 } });
  mocks.settings.mockResolvedValue(policy);
  mocks.waitlist.mockResolvedValue([request]);
  mocks.save.mockImplementation(async (_id, admission) => ({ admission, pending_count: 1 }));
  mocks.decide.mockResolvedValue(undefined);
  if (!HTMLDialogElement.prototype.showModal)
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
  if (!HTMLDialogElement.prototype.close)
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new Event('close'));
    };
});
afterEach(() => {
  w?.unmount();
  w = undefined;
});
async function render(locale = 'en') {
  w = mount(Settings, {
    props: { rankingId: id },
    global: { plugins: [createI18n({ legacy: false, locale, messages: { en, 'pt-BR': pt } })] },
  });
  await flushPromises();
  return w;
}
async function click(label: string, dialog = false) {
  const parent = dialog ? w!.get('dialog') : w!;
  const button = parent.findAll('button').find((b) => b.text() === label);
  if (!button) throw new Error('Missing button ' + label);
  await button.trigger('click');
  await flushPromises();
}
test('owner confirmation changes policy and preserves paused requests, without implicit approval', async () => {
  const view = await render('pt-BR');
  expect(view.text()).toContain('Synthetic <member>');
  expect(view.html()).toContain('Synthetic &lt;member&gt;');
  expect(view.html()).not.toContain(other);
  await click(pt.rankings.admission.INVITATION);
  expect(view.text()).toContain('solicitações pendentes');
  expect(mocks.save).not.toHaveBeenCalled();
  mocks.settings.mockResolvedValue({ admission: 'INVITATION', pending_count: 1 });
  await click(pt.rankingDetail.admissionChangeConfirm, true);
  expect(mocks.save).toHaveBeenCalledExactlyOnceWith(id, 'INVITATION');
  expect(mocks.decide).not.toHaveBeenCalled();
  expect(view.text()).toContain(pt.rankingDetail.admissionPaused);
  expect(
    view.findAll('button').filter((b) => b.text() === pt.rankingDetail.admissionApproveConfirm),
  ).toHaveLength(0);
  expect(view.text()).toContain(pt.rankingDetail.admissionRejectConfirm);
});
test('approval needs explicit confirmation, and fresh read removes the decided request', async () => {
  const view = await render();
  await click(en.rankingDetail.admissionApproveConfirm);
  expect(mocks.decide).not.toHaveBeenCalled();
  mocks.settings.mockResolvedValue({ admission: 'APPROVAL', pending_count: 0 });
  mocks.waitlist.mockResolvedValue([]);
  await click(en.rankingDetail.admissionApproveConfirm, true);
  expect(mocks.decide).toHaveBeenCalledExactlyOnceWith(id, other, 'approve');
  expect(view.text()).toContain(en.rankingDetail.admissionEmpty);
  expect(view.text()).not.toContain('Synthetic <member>');
  expect(view.emitted('interaction')?.at(-1)).toEqual(['idle']);
});
test('unknown decision clears stale requests and requires manual read before another write', async () => {
  const view = await render();
  await click(en.rankingDetail.admissionRejectConfirm);
  mocks.decide.mockRejectedValueOnce(new Error('server uncertain'));
  await click(en.rankingDetail.admissionRejectConfirm, true);
  expect(view.text()).toContain(en.rankingDetail.admissionUnknown);
  expect(view.text()).not.toContain('Synthetic <member>');
  expect(mocks.decide).toHaveBeenCalledTimes(1);
  await click(en.rankingDetail.admissionRefresh);
  expect(view.text()).toContain(en.rankingDetail.admissionReconciled);
  expect(mocks.decide).toHaveBeenCalledTimes(1);
});
test('scope loss discards late private requests and does not allow action', async () => {
  const delayed = Promise.withResolvers<(typeof request)[]>();
  mocks.waitlist.mockReturnValueOnce(delayed.promise);
  const view = await render();
  const first = mocks.waitlist.mock.calls[0]![1] as AbortSignal;
  mocks.settings.mockRejectedValueOnce({ response: { status: 403 } });
  await view.setProps({ rankingId: other });
  delayed.resolve([request]);
  await flushPromises();
  expect(first.aborted).toBe(true);
  expect(view.text()).not.toContain('Synthetic <member>');
  expect(view.find('.mm-admission-danger').exists()).toBe(false);
});
