import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { reactive } from 'vue';
import { expect, test, vi, beforeEach } from 'vitest';
import en from '../../i18n/locales/en';
import Dialog from '../../src/modules/ranking/components/CollectionAddDialog.vue';
import Picker from '../../src/modules/ranking/components/RankingCatalogPicker.vue';
import Confirm from '../../src/core/components/BaseConfirmDialog.vue';

const mocks = vi.hoisted(() => ({
  user: null as any,
  record: vi.fn(),
  refresh: vi.fn(),
  show: vi.fn(),
}));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => mocks.user }));
vi.mock('~/modules/progression/utils/progressionStore', () => ({
  useProgressionStore: () => ({ refresh: mocks.refresh }),
}));
vi.mock('../../src/modules/ranking/composables/useCollectionEntryChanges', () => ({
  useCollectionEntryChanges: () => ({ record: mocks.record }),
}));
const rank = '11111111-1111-4111-8111-111111111111';
const entry = '22222222-2222-4222-8222-222222222222';
beforeEach(() => {
  vi.resetAllMocks();
  mocks.user = reactive({ user: { isLoged: true, generation: 'a' }, isAdmin: false });
});
function render() {
  return mount(Dialog, {
    props: { rankingId: rank, open: true, canAdd: true },
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
      stubs: {
        BaseModal: {
          props: ['modelValue', 'requestClose'],
          template:
            '<section v-if="modelValue"><button @click="requestClose()">X</button><slot /></section>',
        },
        RankingCatalogPicker: true,
        BaseConfirmDialog: { methods: { show: mocks.show }, template: '<div />' },
        NuxtLink: true,
      },
    },
  });
}
test('clean dismisses without confirmation; dirty dismiss can cancel or discard', async () => {
  const w = render();
  expect(w.vm.allowDismiss()).toBe(true);
  await w.get('button').trigger('click');
  expect(w.emitted('requestClose')).toHaveLength(1);
  w.getComponent(Picker).vm.$emit('interaction', 'draft');
  const cancel = w.vm.allowDismiss();
  expect(mocks.show).toHaveBeenCalledTimes(1);
  w.getComponent(Confirm).vm.$emit('cancel');
  expect(await cancel).toBe(false);
  const confirm = w.vm.allowDismiss();
  w.getComponent(Confirm).vm.$emit('ok');
  expect(await confirm).toBe(true);
  w.unmount();
});
test('active writes are blocked, uncertain writes warn explicitly and retain reconciliation', async () => {
  const w = render();
  w.getComponent(Picker).vm.$emit('interaction', 'pending');
  expect(w.vm.allowDismiss()).toBe(false);
  await flushPromises();
  expect(w.text()).toContain(en.rankingTmdbPicker.busyLeave);
  expect(mocks.show).not.toHaveBeenCalled();
  w.getComponent(Picker).vm.$emit('interaction', 'uncertain');
  const decision = w.vm.allowDismiss();
  expect(mocks.show.mock.calls[0][0].message()).toBe(en.rankingTmdbPicker.uncertainLeaveHint);
  w.getComponent(Confirm).vm.$emit('cancel');
  expect(await decision).toBe(false);
  w.unmount();
});
test('only exact current receipt records revision and resets picker; clean leave afterward', async () => {
  const w = render();
  const old = w.getComponent(Picker).vm;
  old.$emit('imported', { rankingId: rank, entryId: 'invalid', disposition: 'new' });
  expect(mocks.record).not.toHaveBeenCalled();
  old.$emit('interaction', 'pending');
  old.$emit('imported', { rankingId: rank, entryId: entry, disposition: 'new' });
  old.$emit('interaction', 'draft');
  await flushPromises();
  expect(mocks.record).toHaveBeenCalledWith(rank, {
    rankingId: rank,
    entryId: entry,
    disposition: 'new',
  });
  expect(mocks.refresh).toHaveBeenCalledTimes(1);
  expect(w.text()).toContain(en.rankingCatalogPicker.added);
  expect(w.getComponent(Picker).vm).not.toBe(old);
  expect(w.vm.allowDismiss()).toBe(true);
  await w.setProps({ canAdd: false });
  expect(w.findComponent(Picker).exists()).toBe(false);
  w.unmount();
});
