import { mount, flushPromises } from '@vue/test-utils';
import { expect, test } from 'vitest';
import Popup from '../../src/core/components/BasePopupDisclosure.vue';

test('anchored disclosure is a button with independent keyboard and outside dismissal', async () => {
  const w = mount(Popup, {
    props: { label: 'Add to list' },
    attachTo: document.body,
    slots: { default: '<button disabled>Unavailable</button><button>Eligible list</button>' },
  });
  const trigger = w.get('.mm-popup-disclosure-trigger');
  expect(trigger.attributes('aria-expanded')).toBe('false');
  expect(w.find('.mm-disclosure-popup').exists()).toBe(false);
  await trigger.trigger('keydown', { key: 'ArrowDown' });
  await flushPromises();
  expect(trigger.attributes('aria-expanded')).toBe('true');
  const popup = w.get('.mm-disclosure-popup');
  expect(popup.classes()).toContain('mm-popup-surface');
  expect(document.activeElement?.textContent).toBe('Eligible list');
  const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true, bubbles: true });
  document.activeElement!.dispatchEvent(escape);
  await flushPromises();
  expect(escape.defaultPrevented).toBe(true);
  expect(document.activeElement).toBe(trigger.element);
  expect(w.find('.mm-disclosure-popup').exists()).toBe(false);
  await trigger.trigger('click');
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  await flushPromises();
  expect(w.find('.mm-disclosure-popup').exists()).toBe(false);
  w.unmount();
});
