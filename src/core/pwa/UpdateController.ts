import { reactive } from 'vue';

const CHECK_GAP = 5000;
const CHECK_INTERVAL = 60000;
const REMIND_AFTER = 300000;
const ACTIVATION_TIMEOUT = 20000;

/** One native registration per app; only the client that explicitly accepts reloads. */
export function createPwaUpdateController(host: Window) {
  const state = reactive({
    available: false,
    applying: false,
    online: host.navigator.onLine !== false,
    failed: false,
  });
  const workers = host.navigator.serviceWorker;
  if (!workers) return { state, later() {}, accept() {}, dispose() {} };

  let disposed = false;
  let registration: ServiceWorkerRegistration | undefined;
  let installing: ServiceWorker | null = null;
  let controlled = workers.controller;
  let externallyActivated: ServiceWorker | null = null;
  let dismissed: ServiceWorker | null = null;
  let remindAt = 0;
  let checking = false;
  let lastCheck = -Infinity;
  let reloaded = false;
  let activationTimer: number | undefined;

  function waiting(): ServiceWorker | null {
    const worker = registration?.waiting;
    return registration?.active && workers.controller && worker?.state === 'installed'
      ? worker
      : null;
  }
  function offer(): ServiceWorker | null {
    return waiting() ?? externallyActivated;
  }
  function reconcile() {
    if (disposed || reloaded) return;
    const candidate = offer();
    state.available = Boolean(candidate && (candidate !== dismissed || Date.now() >= remindAt));
  }
  function watchInstalling() {
    const candidate = registration?.installing ?? null;
    if (candidate !== installing) {
      installing?.removeEventListener('statechange', workerChanged);
      installing = candidate;
      installing?.addEventListener('statechange', workerChanged);
    }
    reconcile();
  }
  function workerChanged() {
    reconcile();
    // The browser may update the registration's waiting/installing slot just
    // after dispatching the worker's state transition.
    queueMicrotask(() => {
      if (!disposed) watchInstalling();
    });
  }
  function clearActivationTimer() {
    if (activationTimer !== undefined) host.clearTimeout(activationTimer);
    activationTimer = undefined;
  }
  function reloadAccepted() {
    if (disposed || reloaded) return;
    reloaded = true;
    clearActivationTimer();
    host.location.reload();
  }
  function controllerChanged() {
    if (disposed || reloaded) return;
    const previous = controlled;
    controlled = workers.controller;
    if (previous && controlled && previous !== controlled) {
      if (state.applying) {
        reloadAccepted();
        return;
      }
      // A different tab may accept the version, or the browser may take over
      // after another client closes. Never reload this unconsenting client.
      externallyActivated = controlled;
    }
    reconcile();
  }
  function attach(value: ServiceWorkerRegistration) {
    if (disposed) return;
    registration = value;
    value.addEventListener('updatefound', watchInstalling);
    watchInstalling();
  }
  async function check() {
    if (disposed || reloaded) return;
    state.online = host.navigator.onLine !== false;
    reconcile();
    if (
      !state.online ||
      host.document.visibilityState !== 'visible' ||
      checking ||
      state.applying ||
      Date.now() - lastCheck < CHECK_GAP
    )
      return;
    checking = true;
    lastCheck = Date.now();
    try {
      if (!registration) {
        const value = await workers.register('/sw.js', { scope: '/', updateViaCache: 'none' });
        if (disposed || reloaded) return;
        attach(value);
      }
      // Registration itself installs the first worker. Updates to an already
      // active registration need an explicit bounded check on long-lived SPAs.
      if (registration?.active && !registration.installing) await registration.update();
    } catch {
      // A transient offline/registration error never blocks the app.
    } finally {
      checking = false;
      if (!disposed) watchInstalling();
    }
  }
  function wake() {
    void check();
  }
  function later() {
    if (state.applying) return;
    dismissed = offer();
    remindAt = Date.now() + REMIND_AFTER;
    state.failed = false;
    reconcile();
  }
  function activationFailed() {
    clearActivationTimer();
    state.applying = false;
    state.failed = true;
    reconcile();
  }
  function accept() {
    if (disposed || reloaded || state.applying || !state.available || !state.online) return;
    const worker = waiting();
    if (!worker && externallyActivated) {
      reloadAccepted();
      return;
    }
    if (!worker) {
      reconcile();
      return;
    }
    state.applying = true;
    state.failed = false;
    try {
      activationTimer = host.setTimeout(() => {
        controllerChanged();
        if (!reloaded) activationFailed();
      }, ACTIVATION_TIMEOUT);
      // Workbox prompt-mode generated worker handles this exact message.
      worker.postMessage({ type: 'SKIP_WAITING' });
    } catch {
      activationFailed();
    }
  }
  workers.addEventListener('controllerchange', controllerChanged);
  host.addEventListener('focus', wake);
  host.addEventListener('online', wake);
  host.addEventListener('offline', wake);
  host.document.addEventListener('visibilitychange', wake);
  const interval = host.setInterval(wake, CHECK_INTERVAL);
  wake();

  function dispose() {
    disposed = true;
    host.clearInterval(interval);
    clearActivationTimer();
    workers.removeEventListener('controllerchange', controllerChanged);
    registration?.removeEventListener('updatefound', watchInstalling);
    installing?.removeEventListener('statechange', workerChanged);
    host.removeEventListener('focus', wake);
    host.removeEventListener('online', wake);
    host.removeEventListener('offline', wake);
    host.document.removeEventListener('visibilitychange', wake);
  }
  return { state, later, accept, dispose };
}
