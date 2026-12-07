import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createSSRApp, reactive } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createI18n } from 'vue-i18n';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import en from '../../i18n/locales/en/ranking-integrations.json';
import pt from '../../i18n/locales/pt-BR/ranking-integrations.json';

const kit = vi.hoisted(() => ({
  list: vi.fn(),
  configure: vi.fn(),
  disconnect: vi.fn(),
  diagnostics: vi.fn(),
  presentation: vi.fn(),
  savePresentation: vi.fn(),
  user: null as { user: { generation: string; isLoged: boolean } } | null,
}));
vi.mock('~/core/stores/UserStore', () => ({ useUserStore: () => kit.user }));
vi.mock('../../src/modules/ranking/services/RankingIntegrationsService', () => ({ default: kit }));
import Settings from '../../src/modules/ranking/components/RankingIntegrationsSettings.vue';

const id = 'abcdefab-2222-4222-8222-222222222222';
const other = 'abcdefab-3333-4333-8333-333333333333';
const synthetic =
  'https://discord.com/api/webhooks/123456789012345678/synthetic_token_not_a_real_secret';
let wrapper: VueWrapper | undefined;
function locale(lang: string) {
  return createI18n({
    legacy: false,
    locale: lang,
    messages: {
      en: { rankingIntegrations: en, components: { cancel: 'Cancel' } },
      'pt-BR': { rankingIntegrations: pt, components: { cancel: 'Cancelar' } },
    },
    missingWarn: false,
    fallbackWarn: false,
  });
}
async function show(lang = 'en', active = true) {
  wrapper = mount(Settings, {
    props: { rankingId: id, active },
    global: { plugins: [locale(lang)] },
  });
  await flushPromises();
  return wrapper;
}
function button(text: string) {
  const b = wrapper?.findAll('button').find((item) => item.text() === text);
  if (!b) throw new Error(`Missing button ${text}`);
  return b;
}
async function click(text: string) {
  await button(text).trigger('click');
  await flushPromises();
}
beforeEach(() => {
  vi.resetAllMocks();
  kit.user = reactive({ user: { generation: 'a', isLoged: true } });
  kit.list.mockResolvedValue(false);
  kit.configure.mockResolvedValue(true);
  kit.disconnect.mockResolvedValue(false);
  kit.presentation.mockResolvedValue({ role_id: null, bot_name: null });
  kit.savePresentation.mockImplementation(async (_id, input) => input);
  kit.diagnostics.mockResolvedValue({
    configured: true,
    dispatch_enabled: true,
    pending_count: 2,
    reserved_count: 0,
    exhausted_count: 1,
  });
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
  wrapper?.unmount();
  wrapper = undefined;
});

test('owner scope is checked only on the selected tab and SSR never starts the read', async () => {
  const app = createSSRApp(Settings, { rankingId: id, active: true });
  app.use(locale('en'));
  const html = await renderToString(app);
  expect(html).not.toContain(en.connect);
  expect(html).not.toContain(en.checkDiagnostics);
  expect(kit.list).not.toHaveBeenCalled();

  const view = await show('en', false);
  expect(view.find('form').exists()).toBe(false);
  expect(kit.list).not.toHaveBeenCalled();
  await view.setProps({ active: true });
  await flushPromises();
  expect(kit.list).toHaveBeenCalledTimes(1);
  expect(view.get('.mm-integration-form').isVisible()).toBe(true);
});
test.each([
  ['en', en],
  ['pt-BR', pt],
] as const)(
  'direct owner controls are visible without a second disclosure (%s)',
  async (lang, labels) => {
    const view = await show(lang);
    expect(view.get('h2').text()).toBe('Discord');
    expect(view.text()).toContain(labels.disconnected);
    expect(view.get('input').attributes('type')).toBe('password');
    expect(view.get('input').attributes('autocomplete')).toBe('new-password');
    expect(button(labels.connect).isVisible()).toBe(true);
    expect(button(labels.connect).attributes('disabled')).toBeDefined();
    expect(button(labels.checkDiagnostics).isVisible()).toBe(true);
    expect(view.findAll('button').some((b) => b.text() === labels.title)).toBe(false);
    expect(kit.configure).not.toHaveBeenCalled();
  },
);
test('connection write blocks navigation until settled, never echoes the credential and diagnostics remain read-only', async () => {
  const view = await show();
  const hold = Promise.withResolvers<boolean>();
  kit.configure.mockReturnValueOnce(hold.promise);
  await view.get('input').setValue(synthetic);
  await view.get('form').trigger('submit');
  expect(kit.configure).toHaveBeenCalledExactlyOnceWith(id, synthetic);
  expect(view.emitted('pending')).toEqual([[true]]);
  expect((view.get('input').element as HTMLInputElement).value).toBe('');
  expect(view.text()).not.toContain(synthetic);
  expect(button(en.connect).attributes('disabled')).toBeDefined();
  await view.get('form').trigger('submit');
  expect(kit.configure).toHaveBeenCalledTimes(1);
  hold.resolve(true);
  await flushPromises();
  expect(view.emitted('pending')?.at(-1)).toEqual([false]);
  expect(view.text()).toContain(en.connected);
  await click(en.checkDiagnostics);
  expect(kit.diagnostics).toHaveBeenCalledExactlyOnceWith(id, expect.any(AbortSignal));
  expect(view.get('.mm-diagnostic-results').text()).toContain('2');
  expect(kit.configure).toHaveBeenCalledTimes(1);
  expect(kit.disconnect).not.toHaveBeenCalled();
});
test('disconnect retains confirmation and a continuous pending guard', async () => {
  kit.list.mockResolvedValue(true);
  const view = await show();
  await click(en.disconnect);
  expect(view.text()).toContain(en.disconnectHint);
  expect(view.emitted('pending')?.at(-1)).toEqual([true]);
  expect(kit.disconnect).not.toHaveBeenCalled();
  await click('Cancel');
  expect(view.emitted('pending')?.at(-1)).toEqual([false]);
  const hold = Promise.withResolvers<boolean>();
  kit.disconnect.mockReturnValueOnce(hold.promise);
  await click(en.disconnect);
  // BaseConfirmDialog has a second button with the same localized label.
  const confirm = view
    .findAll('button')
    .filter((b) => b.text() === en.disconnect)
    .at(-1)!;
  await confirm.trigger('click');
  await flushPromises();
  expect(kit.disconnect).toHaveBeenCalledExactlyOnceWith(id);
  expect(view.emitted('pending')).toEqual([[true], [false], [true]]);
  hold.resolve(false);
  await flushPromises();
  expect(view.emitted('pending')?.at(-1)).toEqual([false]);
  expect(view.text()).toContain(en.disconnectedNotice);
});
test.each([401, 403, 404])(
  'scope denial %s never renders status, credential or actions',
  async (status) => {
    kit.list.mockRejectedValueOnce({ response: { status } });
    const view = await show();
    expect(view.text()).toContain(en.notAuthorized);
    expect(view.find('input').exists()).toBe(false);
    expect(view.find('.mm-diagnostics').exists()).toBe(false);
    expect(kit.configure).not.toHaveBeenCalled();
  },
);
test('an initial transient read failure can be retried without showing write controls', async () => {
  kit.list.mockRejectedValueOnce(new Error('offline'));
  const view = await show();
  expect(view.text()).toContain(en.readFailed);
  expect(view.find('input').exists()).toBe(false);
  await click(en.check);
  expect(view.get('.mm-integration-form').exists()).toBe(true);
  expect(view.text()).not.toContain(en.readFailed);
});
test('unconfirmed write leaves no credential and requires a new authoritative read', async () => {
  kit.configure.mockRejectedValueOnce(new Error('offline'));
  const view = await show();
  await view.get('input').setValue(synthetic);
  await view.get('form').trigger('submit');
  await flushPromises();
  expect(view.text()).toContain(en.unknown);
  expect(view.find('input').exists()).toBe(false);
  expect(kit.list).toHaveBeenCalledTimes(1);
  kit.list.mockResolvedValueOnce(true);
  await click(en.check);
  expect(view.text()).toContain(en.checked);
  expect(view.text()).toContain(en.connected);
  expect((view.get('input').element as HTMLInputElement).value).toBe('');
  expect(kit.configure).toHaveBeenCalledTimes(1);
});
test('tab departure clears an unsent draft, aborts a diagnostic and refreshes status on return', async () => {
  const view = await show();
  await view.get('input').setValue(synthetic);
  const hold = Promise.withResolvers<unknown>();
  kit.diagnostics.mockReturnValueOnce(hold.promise);
  await click(en.checkDiagnostics);
  const signal = kit.diagnostics.mock.calls[0]?.[1] as AbortSignal;
  await view.setProps({ active: false });
  expect(signal.aborted).toBe(true);
  expect(view.find('input').exists()).toBe(false);
  hold.resolve({ pending_count: 99 });
  await view.setProps({ active: true });
  await flushPromises();
  expect(kit.list).toHaveBeenCalledTimes(2);
  expect((view.get('input').element as HTMLInputElement).value).toBe('');
  expect(view.find('.mm-diagnostic-results').exists()).toBe(false);
  expect(kit.configure).not.toHaveBeenCalled();
});
test('late owner read from a previous collection cannot restore denied controls', async () => {
  const hold = Promise.withResolvers<boolean>();
  kit.list.mockReturnValueOnce(hold.promise).mockRejectedValueOnce({ response: { status: 403 } });
  const view = await show();
  const signal = kit.list.mock.calls[0]?.[1] as AbortSignal;
  await view.setProps({ rankingId: other });
  expect(signal.aborted).toBe(true);
  hold.resolve(true);
  await flushPromises();
  expect(view.text()).toContain(en.notAuthorized);
  expect(view.find('input').exists()).toBe(false);
});

test.each([
  ['en', en],
  ['pt-BR', pt],
] as const)(
  'presentation controls require a configured owner and save independently (%s)',
  async (lang, labels) => {
    kit.list.mockResolvedValue(true);
    kit.presentation.mockResolvedValue({ role_id: '123456789012345678', bot_name: 'Cinema' });
    const view = await show(lang);
    expect(kit.presentation).toHaveBeenCalledExactlyOnceWith(id, expect.any(AbortSignal));
    expect(view.text()).toContain(labels.presentation.roleHelp);
    const role = view.get('#collection-discord-role');
    const name = view.get('#collection-discord-name');
    expect((role.element as HTMLInputElement).value).toBe('123456789012345678');
    expect((name.element as HTMLInputElement).value).toBe('Cinema');
    expect(button(labels.presentation.save).attributes('disabled')).toBeDefined();
    await role.setValue('invalid');
    expect(button(labels.presentation.save).attributes('disabled')).toBeDefined();
    expect(view.text()).toContain(labels.presentation.invalid);
    await role.setValue('987654321012345678');
    await name.setValue('🎬 Film club');
    const hold = Promise.withResolvers<unknown>();
    kit.savePresentation.mockReturnValueOnce(hold.promise);
    await view.get('.mm-discord-presentation form').trigger('submit');
    expect(kit.savePresentation).toHaveBeenCalledExactlyOnceWith(id, {
      role_id: '987654321012345678',
      bot_name: '🎬 Film club',
    });
    expect(view.emitted('pending')?.at(-1)).toEqual([true]);
    expect(button(labels.replace).attributes('disabled')).toBeDefined();
    expect(button(labels.disconnect).attributes('disabled')).toBeDefined();
    await view.get('.mm-discord-presentation form').trigger('submit');
    expect(kit.savePresentation).toHaveBeenCalledTimes(1);
    hold.resolve({ role_id: '987654321012345678', bot_name: '🎬 Film club' });
    await flushPromises();
    expect(view.text()).toContain(labels.presentation.saved);
    expect(view.emitted('pending')?.at(-1)).toEqual([false]);
    await click(labels.presentation.clear);
    expect((role.element as HTMLInputElement).value).toBe('');
    expect((name.element as HTMLInputElement).value).toBe('');
    expect(kit.savePresentation).toHaveBeenCalledTimes(1);
    await view.get('.mm-discord-presentation form').trigger('submit');
    await flushPromises();
    expect(kit.savePresentation).toHaveBeenLastCalledWith(id, { role_id: null, bot_name: null });
    expect(kit.configure).not.toHaveBeenCalled();
    expect(kit.disconnect).not.toHaveBeenCalled();
  },
);

test('unconfigured collection never reads or exposes presentation controls', async () => {
  const view = await show();
  expect(kit.presentation).not.toHaveBeenCalled();
  expect(view.find('.mm-discord-presentation').exists()).toBe(false);
});
test('late presentation read cannot populate another collection', async () => {
  kit.list.mockResolvedValueOnce(true).mockRejectedValueOnce({ response: { status: 403 } });
  const hold = Promise.withResolvers<unknown>();
  kit.presentation.mockReturnValueOnce(hold.promise);
  const view = await show();
  const signal = kit.presentation.mock.calls[0]?.[1] as AbortSignal;
  await view.setProps({ rankingId: other });
  expect(signal.aborted).toBe(true);
  hold.resolve({ role_id: '123456789012345678', bot_name: 'old' });
  await flushPromises();
  expect(view.find('.mm-discord-presentation').exists()).toBe(false);
  expect(view.text()).toContain(en.notAuthorized);
});
test('unconfirmed presentation write requires authoritative reload and does not retry', async () => {
  kit.list.mockResolvedValue(true);
  kit.savePresentation.mockRejectedValueOnce(new Error('offline'));
  const view = await show();
  await view.get('#collection-discord-name').setValue('Cinema');
  await view.get('.mm-discord-presentation form').trigger('submit');
  await flushPromises();
  expect(view.text()).toContain(en.presentation.unknown);
  expect(view.find('#collection-discord-name').exists()).toBe(false);
  expect(kit.savePresentation).toHaveBeenCalledTimes(1);
  kit.presentation.mockResolvedValueOnce({ role_id: null, bot_name: 'Cinema' });
  await click(en.presentation.reload);
  expect((view.get('#collection-discord-name').element as HTMLInputElement).value).toBe('Cinema');
  expect(kit.savePresentation).toHaveBeenCalledTimes(1);
});
