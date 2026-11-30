import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import { reactive } from 'vue';
import { beforeEach, expect, test, vi } from 'vitest';
import EntryDescription from '../../src/modules/ranking/components/CollectionEntryDescription.vue';
import en from '../../i18n/locales/en';
import pt from '../../i18n/locales/pt-BR';
const mocks = vi.hoisted(() => ({ save: vi.fn(), detail: vi.fn(), user: null as any }));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => mocks.user }));
vi.mock('../../src/modules/ranking/services/CollectionLibraryService', () => ({
  default: { saveEntryDescription: mocks.save, detail: mocks.detail },
}));
const rankingId = '11111111-1111-4111-8111-111111111111';
const entryId = '22222222-2222-4222-8222-222222222222';
beforeEach(() => {
  vi.resetAllMocks();
  mocks.user = reactive({ user: { isLoged: true, generation: 1 } });
});
function wrapper(description: string | null, canEdit: boolean, locale = 'en') {
  return mount(EntryDescription, {
    props: { rankingId, entryId, description, canEdit },
    global: { plugins: [createI18n({ legacy: false, locale, messages: { en, 'pt-BR': pt } })] },
  });
}
test('read-only note preserves multiline plain text and never exposes editing', () => {
  const w = wrapper('A note\n<script>literal</script>', false);
  expect(w.get('.mm-entry-description-text').text()).toContain('<script>literal</script>');
  expect(w.find('script').exists()).toBe(false);
  expect(w.find('button').exists()).toBe(false);
  w.unmount();
  const empty = wrapper(null, false);
  expect(empty.find('section').exists()).toBe(false);
  empty.unmount();
});
test('explicit Portuguese edit, Unicode count, and clear do not touch global metadata', async () => {
  const w = wrapper('anotação', true, 'pt-BR');
  await w.get('header button').trigger('click');
  expect(w.get('label').text()).toBe('Descrição na coleção');
  await w.get('textarea').setValue('😀'.repeat(501));
  expect(w.get('textarea').attributes('aria-invalid')).toBe('true');
  expect(w.get('button[type=submit]').attributes('disabled')).toBeDefined();
  await w.get('textarea').setValue('😀'.repeat(500));
  expect(w.get('#entry-description-count').text()).toContain('500 / 500');
  await w.get('textarea').setValue('   ');
  mocks.save.mockResolvedValue(null);
  expect(mocks.save).not.toHaveBeenCalled();
  await w.get('form').trigger('submit');
  await flushPromises();
  expect(mocks.save).toHaveBeenCalledWith(rankingId, entryId, '   ', expect.any(AbortSignal));
  expect(w.emitted('updated')).toEqual([[null, true]]);
  expect(w.text()).toContain('Nenhuma descrição ainda.');
  w.unmount();
});
test('ambiguous save requires authoritative refresh before any resend', async () => {
  const w = wrapper('old', true);
  await w.get('header button').trigger('click');
  await w.get('textarea').setValue('new');
  mocks.save.mockRejectedValue(new Error('network'));
  await w.get('form').trigger('submit');
  await flushPromises();
  expect(w.find('button[type=submit]').exists()).toBe(false);
  expect(w.text()).toContain('Could not confirm');
  mocks.detail.mockResolvedValue({ entry_description: 'new', can_edit_entry_description: true });
  await w.get('form button').trigger('click');
  await flushPromises();
  expect(w.get('.mm-entry-description-text').text()).toBe('new');
  expect(mocks.save).toHaveBeenCalledTimes(1);
  w.unmount();
});
test('late writes after scope change are discarded and permission loss removes authoring', async () => {
  const w = wrapper('old', true);
  await w.get('header button').trigger('click');
  await w.get('textarea').setValue('new');
  let resolve!: (value: string) => void;
  mocks.save.mockImplementation(() => new Promise<string>((r) => (resolve = r)));
  await w.get('form').trigger('submit');
  await w.setProps({ entryId: rankingId, canEdit: false, description: 'different' });
  resolve('new');
  await flushPromises();
  expect(w.get('.mm-entry-description-text').text()).toBe('different');
  expect(w.emitted('updated')).toBeUndefined();
  expect(w.find('button').exists()).toBe(false);
  w.unmount();
});
test('403 removes protected description immediately and signals lost scope', async () => {
  const w = wrapper('old', true);
  await w.get('header button').trigger('click');
  await w.get('textarea').setValue('new');
  mocks.save.mockRejectedValue({ response: { status: 403 } });
  await w.get('form').trigger('submit');
  await flushPromises();
  expect(w.emitted('scopeLost')).toEqual([[403]]);
  expect(w.find('section').exists()).toBe(false);
  w.unmount();
});
