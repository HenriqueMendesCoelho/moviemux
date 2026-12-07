export type ConstraintControl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

export function validityMessage(control: ConstraintControl): string | undefined {
  const validity = control.validity;
  if (!control.willValidate || validity.valid) return;
  if (validity.valueMissing) return 'components.required';
  if (validity.typeMismatch && control instanceof HTMLInputElement && control.type === 'email')
    return 'components.invalidEmail';
  if (validity.tooShort) return 'components.valueTooShort';
  if (validity.tooLong) return 'components.valueTooLong';
  if (validity.rangeUnderflow || validity.rangeOverflow || validity.stepMismatch)
    return 'components.invalidRange';
  return 'components.invalidValue';
}

function controlOf(event: Event): ConstraintControl | undefined {
  const target = event.target;
  if (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  )
    return target;
}

type Feedback = {
  element: HTMLElement;
  previousInvalid: string | null;
};

/** Keep native submission blocking, replace only the browser-owned presentation. */
export function installNativeConstraintFeedback(
  root: Document,
  translate: (key: string) => string,
) {
  const feedback = new WeakMap<ConstraintControl, Feedback>();
  let firstInvalid: ConstraintControl | undefined;
  let sequence = 0;
  let focusTimer: ReturnType<typeof setTimeout> | undefined;

  function clear(control: ConstraintControl) {
    const current = feedback.get(control);
    if (!current) return;
    const ids = (control.getAttribute('aria-describedby') ?? '')
      .split(/\s+/)
      .filter((id) => id && id !== current.element.id);
    if (ids.length) control.setAttribute('aria-describedby', ids.join(' '));
    else control.removeAttribute('aria-describedby');
    if (current.previousInvalid === null) control.removeAttribute('aria-invalid');
    else control.setAttribute('aria-invalid', current.previousInvalid);
    current.element.remove();
    feedback.delete(control);
  }

  function display(control: ConstraintControl, key: string) {
    let current = feedback.get(control);
    if (!current) {
      const element = root.createElement('small');
      do {
        element.id = 'mm-native-error-' + ++sequence;
      } while (root.getElementById(element.id));
      element.className = 'mm-error mm-native-error';
      element.setAttribute('role', 'alert');
      current = { element, previousInvalid: control.getAttribute('aria-invalid') };
      feedback.set(control, current);
      control.insertAdjacentElement('afterend', element);
      const describedBy = [control.getAttribute('aria-describedby'), element.id].filter(Boolean);
      control.setAttribute('aria-describedby', describedBy.join(' '));
    }
    control.setAttribute('aria-invalid', 'true');
    current.element.textContent = translate(key);
  }

  function invalid(event: Event) {
    const control = controlOf(event);
    if (!control) return;
    const key = validityMessage(control);
    if (!key) return;
    event.preventDefault();
    if (!control.hasAttribute('data-mm-managed-validation')) display(control, key);
    if (!firstInvalid) {
      firstInvalid = control;
      // Chromium can drain microtasks between individual invalid events. Keep the
      // first control across the entire native validation pass.
      focusTimer = setTimeout(() => {
        focusTimer = undefined;
        const first = firstInvalid;
        firstInvalid = undefined;
        if (first?.isConnected && !first.disabled) first.focus();
      }, 0);
    }
  }

  function change(event: Event) {
    const control = controlOf(event);
    if (!control || !feedback.has(control)) return;
    const key = validityMessage(control);
    if (key) display(control, key);
    else clear(control);
  }

  function reset(event: Event) {
    if (!(event.target instanceof HTMLFormElement)) return;
    for (const field of Array.from(event.target.elements)) {
      if (
        field instanceof HTMLInputElement ||
        field instanceof HTMLTextAreaElement ||
        field instanceof HTMLSelectElement
      )
        clear(field);
    }
  }

  root.addEventListener('invalid', invalid, true);
  root.addEventListener('input', change, true);
  root.addEventListener('change', change, true);
  root.addEventListener('reset', reset, true);
  return () => {
    clearTimeout(focusTimer);
    firstInvalid = undefined;
    root.removeEventListener('invalid', invalid, true);
    root.removeEventListener('input', change, true);
    root.removeEventListener('change', change, true);
    root.removeEventListener('reset', reset, true);
    for (const field of root.querySelectorAll<ConstraintControl>('[aria-invalid="true"]'))
      clear(field);
  };
}
