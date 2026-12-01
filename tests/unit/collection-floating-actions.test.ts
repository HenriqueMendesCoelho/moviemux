import { afterEach, expect, test, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import en from '../../i18n/locales/en';
import Fab from '../../src/modules/ranking/components/CollectionFloatingActions.vue';

const href = '/movies/collections/11111111-1111-4111-8111-111111111111';
const mountFab = (canAdd: boolean, canManage: boolean) =>
  mount(Fab, {
    attachTo: document.body,
    props: { href, canAdd, canManage },
    global: {
      plugins: [createI18n({ legacy: false, locale: 'en', messages: { en } })],
      stubs: { NuxtLink: { props: ['to'], template: '<a :href="to"><slot/></a>' } },
    },
  });
function scroll(value: number) {
  Object.defineProperty(window, 'scrollY', { configurable: true, value });
  window.dispatchEvent(new Event('scroll'));
}
afterEach(() => {
  scroll(0);
  vi.restoreAllMocks();
});
test.each([
  [true, true],
  [true, false],
  [false, true],
  [false, false],
])('quick actions independently gate add=%s settings=%s', async (canAdd, canManage) => {
  scroll(0);
  const w = mountFab(canAdd, canManage);
  expect(w.find('.mm-fab-trigger').exists()).toBe(false);
  scroll(900);
  await flushPromises();
  const trigger = w.get('.mm-fab-trigger');
  expect(trigger.attributes('aria-expanded')).toBe('false');
  await trigger.trigger('click');
  expect(trigger.attributes('aria-expanded')).toBe('true');
  expect(w.find('button.mm-fab-add').exists()).toBe(canAdd);
  expect(w.find('a[href="' + href + '/settings"]').exists()).toBe(canManage);
  expect(w.get('.mm-fab-panel button').text()).toContain('Back to top');
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  await flushPromises();
  expect(trigger.attributes('aria-expanded')).toBe('false');
  await trigger.trigger('click');
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  await flushPromises();
  expect(trigger.attributes('aria-expanded')).toBe('false');
  scroll(0);
  await flushPromises();
  expect(w.find('.mm-fab-trigger').exists()).toBe(false);
  w.unmount();
});
test('revoked permission closes group and removes stale destination; top restores focus and reduced motion', async () => {
  scroll(900);
  const heading = document.createElement('header');
  heading.className = 'mm-collection-heading';
  heading.innerHTML = '<h1 tabindex="-1">Collection</h1>';
  document.body.append(heading);
  const w = mountFab(true, true);
  await flushPromises();
  await w.get('.mm-fab-trigger').trigger('click');
  await w.setProps({ canAdd: false, canManage: false });
  expect(w.get('.mm-fab-trigger').attributes('aria-expanded')).toBe('false');
  expect(w.find('a').exists()).toBe(false);
  await w.get('.mm-fab-trigger').trigger('click');
  const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => scroll(0));
  await w.get('.mm-fab-panel button').trigger('click');
  expect(scrollTo).toHaveBeenCalledWith(expect.objectContaining({ top: 0, left: 0 }));
  expect(document.activeElement).toBe(heading.firstElementChild);
  w.unmount();
  heading.remove();
});
test('native blocking dialog and mobile drawer hide quick actions and reset open state', async () => {
  scroll(900);
  const drawer = document.createElement('aside');
  drawer.className = 'mm-sidebar';
  document.body.append(drawer);
  const w = mountFab(true, true);
  await flushPromises();
  await w.get('.mm-fab-trigger').trigger('click');
  drawer.classList.add('is-open');
  window.dispatchEvent(new Event('resize'));
  await flushPromises();
  expect(w.find('.mm-fab-trigger').exists()).toBe(false);
  drawer.classList.remove('is-open');
  window.dispatchEvent(new Event('resize'));
  await flushPromises();
  expect(w.get('.mm-fab-trigger').attributes('aria-expanded')).toBe('false');
  const dialog = document.createElement('dialog');
  dialog.setAttribute('open', '');
  document.body.append(dialog);
  window.dispatchEvent(new Event('resize'));
  await flushPromises();
  expect(w.find('.mm-fab-trigger').exists()).toBe(false);
  dialog.remove();
  drawer.remove();
  w.unmount();
});

test('floating add opens contextual dialog without a navigation link', async () => {
  scroll(900);
  const w = mountFab(true, false);
  await flushPromises();
  await w.get('.mm-fab-trigger').trigger('click');
  await w.get('button.mm-fab-add').trigger('click');
  expect(w.emitted('add')).toHaveLength(1);
  expect(w.get('.mm-fab-trigger').attributes('aria-expanded')).toBe('false');
  expect(w.find('a[href="' + href + '/add"]').exists()).toBe(false);
  w.unmount();
});
