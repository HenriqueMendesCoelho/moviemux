import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { reactive } from 'vue';
import { expect, test, vi } from 'vitest';
import en from '../../i18n/locales/en';
import Name from '../../src/modules/ranking/components/RankingNameSettings.vue';
const mocks = vi.hoisted(() => ({ settings: vi.fn(), save: vi.fn(), user: null as any }));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => mocks.user }));
vi.mock('../../src/modules/ranking/services/RankingNameService', () => ({
  default: { settings: mocks.settings, save: mocks.save },
}));
const id = '11111111-1111-4111-8111-111111111111';
test('unnamed collection can be named and confirmed response updates header', async () => {
  mocks.user = reactive({ user: { isLoged: true, generation: 0 } });
  mocks.settings.mockResolvedValue(null);
  mocks.save.mockResolvedValue('Cinema');
  const w = mount(Name, {
    props: { rankingId: id },
    global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })] },
  });
  await flushPromises();
  await w.get('input').setValue('Cinema');
  await w.get('form').trigger('submit');
  await flushPromises();
  expect(mocks.save).toHaveBeenCalledWith(id, 'Cinema');
  expect(w.emitted('saved')).toEqual([['Cinema']]);
  expect(w.text()).toContain('Name updated.');
  w.unmount();
});
test('a non-owner cannot see or submit owner form', async () => {
  mocks.user = reactive({ user: { isLoged: true, generation: 0 } });
  mocks.settings.mockRejectedValue({ response: { status: 404 } });
  mocks.save.mockClear();
  const w = mount(Name, {
    props: { rankingId: id },
    global: { plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })] },
  });
  await flushPromises();
  expect(w.find('form').exists()).toBe(false);
  expect(mocks.save).not.toHaveBeenCalled();
  w.unmount();
});
