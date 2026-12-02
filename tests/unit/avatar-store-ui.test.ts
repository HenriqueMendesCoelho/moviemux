import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { useUserStore } from '../../src/core/stores/UserStore';
import { useOwnAvatarStore } from '../../src/modules/profile/avatar/store';
import AccountAvatar from '../../src/core/components/AccountAvatar.vue';
import ProfileAvatarPanel from '../../src/modules/profile/avatar/ProfileAvatarPanel.vue';
import { useRuntimeConfig } from './nuxt-stubs';
const mock = vi.hoisted(() => ({
  get: vi.fn(),
  upload: vi.fn(),
  remove: vi.fn(),
  preview: vi.fn(),
  exportCrop: vi.fn(),
  draw: vi.fn(),
}));
vi.mock('../../src/modules/profile/avatar/service', () => ({ AvatarService: mock }));
vi.mock('../../src/modules/profile/avatar/preview', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/modules/profile/avatar/preview')>()),
  createAvatarPreview: mock.preview,
  exportAvatarCrop: mock.exportCrop,
  drawAvatarCrop: mock.draw,
}));
let pinia: ReturnType<typeof createPinia>;
const path = '/avatars/28a4a317-4772-4f87-9ee2-60b4c68311bb',
  other = '/avatars/c5495d9c-714a-4a70-a1cd-41d992b24692';
const file = new File([new Uint8Array([1, 2, 3])], 'photo.png', { type: 'image/png' });
beforeEach(() => {
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { profileAvatarEnabled: true } }));
  pinia = createPinia();
  setActivePinia(pinia);
  const user = useUserStore();
  user.user.isLoged = true;
  user.user.id = 'fixture';
  user.user.generation = 'g';
  user.user.name = 'Synthetic Viewer';
  mock.get.mockReset().mockResolvedValue({ enabled: true, avatar_url: null });
  mock.upload.mockReset().mockResolvedValue({ enabled: true, avatar_url: path });
  mock.remove.mockReset().mockResolvedValue({ enabled: true, avatar_url: null });
  mock.preview.mockReset().mockResolvedValue({ kind: 'unavailable' });
  mock.exportCrop.mockReset();
  mock.draw.mockReset().mockReturnValue(true);
});
afterEach(() => vi.stubGlobal('useRuntimeConfig', useRuntimeConfig));
test('account avatars render only enabled authenticated exact same-origin paths and fall back on error', async () => {
  const wrapper = mount(AccountAvatar, {
    props: { name: 'Synthetic Viewer', avatarUrl: path },
    global: { plugins: [pinia] },
  });
  expect(wrapper.get('img').attributes('src')).toBe('/api' + path);
  await wrapper.get('img').trigger('error');
  expect(wrapper.find('img').exists()).toBe(false);
  expect(wrapper.text()).toBe('SV');
  await wrapper.setProps({ avatarUrl: other });
  expect(wrapper.get('img').attributes('src')).toBe('/api' + other);
  await wrapper.setProps({ avatarUrl: 'https://fixture.invalid/photo.jpg' });
  expect(wrapper.find('img').exists()).toBe(false);
  await wrapper.setProps({ avatarUrl: path });
  useUserStore().user.isLoged = false;
  await flushPromises();
  expect(wrapper.find('img').exists()).toBe(false);
  wrapper.unmount();
});
test('disabled store never fetches and avatar component never loads stale path', async () => {
  vi.stubGlobal('useRuntimeConfig', () => ({ public: { profileAvatarEnabled: false } }));
  const store = useOwnAvatarStore();
  await store.ensure();
  expect(mock.get).not.toHaveBeenCalled();
  const wrapper = mount(AccountAvatar, {
    props: { name: 'Synthetic Viewer', avatarUrl: path },
    global: { plugins: [pinia] },
  });
  expect(wrapper.find('img').exists()).toBe(false);
  expect(wrapper.text()).toBe('SV');
  wrapper.unmount();
});
test('own avatar single-flight update/removal and generation reset', async () => {
  const store = useOwnAvatarStore();
  await Promise.all([store.ensure(), store.ensure()]);
  expect(mock.get).toHaveBeenCalledOnce();
  expect(await store.upload(file, 'image/png')).toBe('confirmed');
  expect(store.avatarUrl).toBe(path);
  expect(await store.remove()).toBe('confirmed');
  expect(store.avatarUrl).toBeNull();
  let complete!: (value: unknown) => void;
  mock.upload.mockReturnValueOnce(
    new Promise((resolve) => {
      complete = resolve;
    }),
  );
  const pending = store.upload(file, 'image/png');
  useUserStore().user.generation = 'new';
  complete({ enabled: true, avatar_url: path });
  expect(await pending).toBe('stale');
  expect(store.avatarUrl).toBeNull();
  expect(store.data).toBeUndefined();
});
test('unknown write requires reread and blocks automatic retry when reread fails', async () => {
  const store = useOwnAvatarStore();
  await store.ensure();
  mock.upload.mockRejectedValueOnce(new Error('offline'));
  mock.get.mockResolvedValueOnce({ enabled: true, avatar_url: other });
  expect(await store.upload(file, 'image/png')).toBe('reconciled');
  expect(store.avatarUrl).toBe(other);
  mock.upload.mockRejectedValueOnce(new Error('offline'));
  mock.get.mockRejectedValueOnce(new Error('offline'));
  expect(await store.upload(file, 'image/png')).toBe('uncertain');
  expect(store.avatarUrl).toBe(other);
  expect(await store.upload(file, 'image/png')).toBe('blocked');
  expect(mock.upload).toHaveBeenCalledTimes(2);
  await store.load();
  expect(store.uncertain).toBe(false);
});
test('profile panel visibly bounds original size/type, blocks unsupported preview and only saves explicit JPEG crop', async () => {
  const wrapper = mount(ProfileAvatarPanel, {
    global: { plugins: [pinia], stubs: { BaseConfirmDialog: true } },
  });
  await flushPromises();
  const input = wrapper.get('input[type=file]');
  expect(input.attributes('accept')).toContain('image/avif');
  expect(wrapper.text()).toContain('1 MB');
  const select = async (f: File) => {
    Object.defineProperty(input.element, 'files', { configurable: true, value: [f] });
    await input.trigger('change');
    await flushPromises();
  };
  await select(new File([new Uint8Array(1000001)], 'bad.png', { type: 'image/png' }));
  expect(wrapper.get('[role=alert]').text()).toContain('1 MB');
  expect(wrapper.get('button[type=submit]').attributes('disabled')).toBeDefined();
  expect(mock.preview).not.toHaveBeenCalled();
  await select(new File(['svg'], 'bad.svg', { type: 'image/svg+xml' }));
  expect(wrapper.get('[role=alert]').text()).toContain('Formato inválido');
  expect(mock.preview).not.toHaveBeenCalled();
  await select(file);
  expect(wrapper.text()).toContain('Prévia indisponível');
  expect(wrapper.get('button[type=submit]').attributes('disabled')).toBeDefined();
  expect(mock.upload).not.toHaveBeenCalled();
  const image = { width: 600, height: 300, close: vi.fn() };
  const cropped = new File([new Uint8Array([1, 2, 3])], 'avatar.jpg', { type: 'image/jpeg' });
  mock.preview.mockResolvedValueOnce({ kind: 'ready', image });
  mock.exportCrop.mockResolvedValueOnce(cropped);
  await select(file);
  expect(wrapper.get('button[type=submit]').attributes('disabled')).toBeUndefined();
  await wrapper.get('input[type=range]').setValue('2');
  await wrapper.get('canvas').trigger('keydown', { key: 'ArrowRight' });
  expect(mock.upload).not.toHaveBeenCalled();
  await wrapper.get('form').trigger('submit.prevent');
  await flushPromises();
  expect(mock.exportCrop).toHaveBeenCalledExactlyOnceWith(image, { zoom: 2, x: 0.1, y: 0 });
  expect(mock.upload).toHaveBeenCalledExactlyOnceWith(cropped, 'image/jpeg');
  expect(image.close).toHaveBeenCalledOnce();
  expect(wrapper.text()).toContain('Foto salva');
  expect(wrapper.get('.mm-profile-avatar-current img').attributes('src')).toBe('/api' + path);
  wrapper.unmount();
});

test('confirmed daily quota keeps current photo and does not reread or retry', async () => {
  const store = useOwnAvatarStore();
  mock.get.mockResolvedValueOnce({ enabled: true, avatar_url: path });
  await store.ensure();
  mock.upload.mockRejectedValueOnce({
    response: { status: 429, data: { data: { code: 'avatar.rate_limit' } } },
  });
  expect(await store.upload(file, 'image/png')).toBe('rate');
  expect(store.avatarUrl).toBe(path);
  expect(mock.get).toHaveBeenCalledOnce();
  expect(mock.upload).toHaveBeenCalledOnce();
});

test('loaded visible avatar opens only its existing projected photo and closes on scope change', async () => {
  const wrapper = mount(AccountAvatar, {
    props: { name: 'Synthetic Viewer', avatarUrl: path },
    global: {
      plugins: [pinia],
      stubs: {
        Teleport: true,
        BaseModal: {
          props: ['modelValue', 'title'],
          emits: ['update:modelValue'],
          template:
            '<div role="dialog" :aria-label="title"><slot /><button class="close-preview" @click="$emit(\'update:modelValue\', false)">Close</button></div>',
        },
      },
    },
  });
  expect(wrapper.find('.mm-avatar-preview-trigger').exists()).toBe(false);
  await wrapper.get('img').trigger('load');
  const trigger = wrapper.get('.mm-avatar-preview-trigger');
  expect(trigger.attributes('aria-label')).toContain('Synthetic Viewer');
  expect(trigger.attributes('aria-haspopup')).toBe('dialog');
  await trigger.trigger('click');
  expect(wrapper.get('[role=dialog] img').attributes('src')).toBe('/api' + path);
  expect(wrapper.get('[role=dialog] img').attributes('referrerpolicy')).toBe('no-referrer');
  await wrapper.get('.close-preview').trigger('click');
  expect(wrapper.find('[role=dialog]').exists()).toBe(false);
  await trigger.trigger('click');
  await wrapper.setProps({ avatarUrl: other });
  expect(wrapper.find('[role=dialog]').exists()).toBe(false);
  expect(wrapper.find('.mm-avatar-preview-trigger').exists()).toBe(false);
  await wrapper.get('img').trigger('load');
  await wrapper.get('.mm-avatar-preview-trigger').trigger('click');
  expect(wrapper.get('[role=dialog] img').attributes('src')).toBe('/api' + other);
  useUserStore().user.generation = 'new';
  await flushPromises();
  expect(wrapper.find('[role=dialog]').exists()).toBe(false);
  expect(wrapper.find('.mm-avatar-preview-trigger').exists()).toBe(false);
  expect(mock.get).not.toHaveBeenCalled();
  wrapper.unmount();
});

test('opt-out or missing visible identity keeps avatar decorative without a preview action', async () => {
  const wrapper = mount(AccountAvatar, {
    props: { name: 'Synthetic Viewer', avatarUrl: path, preview: false },
    global: { plugins: [pinia] },
  });
  await wrapper.get('img').trigger('load');
  expect(wrapper.find('button').exists()).toBe(false);
  expect(wrapper.attributes('aria-hidden')).toBe('true');
  await wrapper.setProps({ preview: true, name: '' });
  await wrapper.get('img').trigger('load');
  expect(wrapper.find('button').exists()).toBe(false);
  await wrapper.setProps({ name: 'Synthetic Viewer', avatarUrl: null });
  expect(wrapper.find('img').exists()).toBe(false);
  expect(wrapper.find('button').exists()).toBe(false);
  expect(mock.get).not.toHaveBeenCalled();
  wrapper.unmount();
});
