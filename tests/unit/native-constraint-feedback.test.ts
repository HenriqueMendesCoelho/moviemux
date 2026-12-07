import { afterEach, describe, expect, it } from 'vitest';
import {
  installNativeConstraintFeedback,
  validityMessage,
} from '~/core/validation/nativeConstraints';

let dispose: (() => void) | undefined;
afterEach(() => {
  dispose?.();
  document.body.innerHTML = '';
});

describe('native field constraints', () => {
  it('keeps native errors blocking, renders localized feedback and focuses the first invalid field', async () => {
    document.body.innerHTML =
      '<form><label>Email<input type="email" required aria-describedby="hint"><span id="hint">Hint</span></label><label>Password<input required type="password"></label></form>';
    dispose = installNativeConstraintFeedback(document, (key) => key);
    const [email, password] = Array.from(document.querySelectorAll('input'));
    const invalid = new Event('invalid', { cancelable: true });
    expect(email!.dispatchEvent(invalid)).toBe(false);
    expect(password!.dispatchEvent(new Event('invalid', { cancelable: true }))).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(document.activeElement).toBe(email);
    expect(document.querySelectorAll('.mm-native-error')).toHaveLength(2);
    expect(email!.nextElementSibling?.textContent).toBe('components.required');
    expect(email!.getAttribute('aria-invalid')).toBe('true');
    email!.value = 'bad';
    email!.dispatchEvent(new Event('input', { bubbles: true }));
    expect(email!.nextElementSibling?.textContent).toBe('components.invalidEmail');
    email!.value = 'test@example.invalid';
    email!.dispatchEvent(new Event('input', { bubbles: true }));
    expect(email!.getAttribute('aria-describedby')).toBe('hint');
    expect(email!.hasAttribute('aria-invalid')).toBe(false);
    expect(document.querySelectorAll('.mm-native-error')).toHaveLength(1);
    document.querySelector('form')!.dispatchEvent(new Event('reset', { bubbles: true }));
    expect(document.querySelectorAll('.mm-native-error')).toHaveLength(0);
  });

  it('does not duplicate managed component feedback', () => {
    document.body.innerHTML = '<form><input required data-mm-managed-validation></form>';
    dispose = installNativeConstraintFeedback(document, (key) => key);
    const control = document.querySelector('input')!;
    expect(control.dispatchEvent(new Event('invalid', { cancelable: true }))).toBe(false);
    expect(document.querySelectorAll('.mm-native-error')).toHaveLength(0);
  });

  it('maps numeric range checks and leaves disabled fields alone', () => {
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '1';
    input.value = '0';
    expect(validityMessage(input)).toBe('components.invalidRange');
    input.disabled = true;
    expect(validityMessage(input)).toBeUndefined();
  });
});
