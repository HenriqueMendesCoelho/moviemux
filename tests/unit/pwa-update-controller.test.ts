import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { createPwaUpdateController } from '../../src/core/pwa/UpdateController';

class Worker extends EventTarget {
  state: ServiceWorkerState = 'activated';
  scriptURL = 'https://fixture.test/sw.js';
  postMessage = vi.fn();
}
class Registration extends EventTarget {
  active = new Worker();
  waiting: Worker | null = null;
  installing: Worker | null = null;
  update = vi.fn().mockResolvedValue(undefined);
}
function fixture() {
  const registration = new Registration();
  const workers = Object.assign(new EventTarget(), {
    controller: registration.active as Worker | null,
    register: vi.fn().mockResolvedValue(registration),
  });
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const reload = vi.fn();
  const nav = { onLine: true, serviceWorker: workers };
  const host = Object.assign(new EventTarget(), {
    document,
    navigator: nav,
    location: { reload },
    setInterval,
    clearInterval,
    setTimeout,
    clearTimeout,
  });
  function waitingWorker() {
    const worker = new Worker();
    worker.state = 'installed';
    registration.installing = worker;
    registration.waiting = worker;
    registration.dispatchEvent(new Event('updatefound'));
    worker.dispatchEvent(new Event('statechange'));
    return worker;
  }
  function takeControl(worker: Worker) {
    worker.state = 'activated';
    registration.active = worker;
    registration.waiting = null;
    registration.installing = null;
    workers.controller = worker;
    workers.dispatchEvent(new Event('controllerchange'));
  }
  return {
    host: host as unknown as Window,
    raw: host,
    nav,
    workers,
    document,
    registration,
    reload,
    waitingWorker,
    takeControl,
  };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-02T00:00:00Z'));
});
afterEach(() => vi.useRealTimers());

test('registers exactly once and coalesces online foreground checks', async () => {
  const f = fixture();
  const controller = createPwaUpdateController(f.host);
  await flushPromises();
  expect(f.workers.register).toHaveBeenCalledExactlyOnceWith('/sw.js', {
    scope: '/',
    updateViaCache: 'none',
  });
  expect(controller.state.available).toBe(false);
  const before = f.registration.update.mock.calls.length;
  await vi.advanceTimersByTimeAsync(5001);
  f.raw.dispatchEvent(new Event('focus'));
  f.raw.dispatchEvent(new Event('focus'));
  f.document.dispatchEvent(new Event('visibilitychange'));
  await flushPromises();
  expect(f.registration.update).toHaveBeenCalledTimes(before + 1);
  f.document.visibilityState = 'hidden';
  await vi.advanceTimersByTimeAsync(60000);
  expect(f.registration.update).toHaveBeenCalledTimes(before + 1);
  f.document.visibilityState = 'visible';
  f.nav.onLine = false;
  f.raw.dispatchEvent(new Event('offline'));
  f.raw.dispatchEvent(new Event('focus'));
  await flushPromises();
  expect(f.registration.update).toHaveBeenCalledTimes(before + 1);
  f.nav.onLine = true;
  f.raw.dispatchEvent(new Event('online'));
  await flushPromises();
  expect(f.registration.update).toHaveBeenCalledTimes(before + 2);
  controller.dispose();
});

test('waiting notification can be deferred without activation or reload, then offered again', async () => {
  const f = fixture();
  const controller = createPwaUpdateController(f.host);
  await flushPromises();
  const worker = f.waitingWorker();
  expect(controller.state.available).toBe(true);
  controller.later();
  expect(controller.state.available).toBe(false);
  expect(worker.postMessage).not.toHaveBeenCalled();
  expect(f.reload).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(300001);
  expect(controller.state.available).toBe(true);
  expect(f.reload).not.toHaveBeenCalled();
  controller.dispose();
});

test('explicit acceptance posts once and reloads only after native control changes', async () => {
  const f = fixture();
  const controller = createPwaUpdateController(f.host);
  await flushPromises();
  const worker = f.waitingWorker();
  controller.accept();
  controller.accept();
  expect(worker.postMessage).toHaveBeenCalledExactlyOnceWith({ type: 'SKIP_WAITING' });
  expect(f.reload).not.toHaveBeenCalled();
  f.takeControl(worker);
  expect(f.reload).toHaveBeenCalledTimes(1);
  f.workers.dispatchEvent(new Event('controllerchange'));
  expect(f.reload).toHaveBeenCalledTimes(1);
  controller.dispose();
});

test('update activated by another tab cannot reload current unsaved page', async () => {
  const f = fixture();
  const controller = createPwaUpdateController(f.host);
  await flushPromises();
  const worker = f.waitingWorker();
  f.takeControl(worker);
  expect(controller.state.available).toBe(true);
  expect(f.reload).not.toHaveBeenCalled();
  expect(worker.postMessage).not.toHaveBeenCalled();
  controller.accept();
  expect(f.reload).toHaveBeenCalledTimes(1);
  controller.dispose();
});

test('first installation or offline acceptance never reloads silently', async () => {
  const f = fixture();
  f.workers.controller = null;
  const controller = createPwaUpdateController(f.host);
  await flushPromises();
  f.takeControl(f.registration.active);
  expect(controller.state.available).toBe(false);
  expect(f.reload).not.toHaveBeenCalled();
  const worker = f.waitingWorker();
  f.nav.onLine = false;
  f.raw.dispatchEvent(new Event('offline'));
  controller.accept();
  expect(worker.postMessage).not.toHaveBeenCalled();
  expect(f.reload).not.toHaveBeenCalled();
  controller.dispose();
});

test('failed or timed-out acceptance leaves a visible retry and never reloads', async () => {
  const f = fixture();
  const controller = createPwaUpdateController(f.host);
  await flushPromises();
  const worker = f.waitingWorker();
  worker.postMessage.mockImplementationOnce(() => {
    throw new Error('unavailable');
  });
  controller.accept();
  expect(controller.state.applying).toBe(false);
  expect(controller.state.available).toBe(true);
  expect(controller.state.failed).toBe(true);
  controller.accept();
  expect(controller.state.applying).toBe(true);
  await vi.advanceTimersByTimeAsync(20001);
  expect(controller.state.applying).toBe(false);
  expect(controller.state.failed).toBe(true);
  expect(f.reload).not.toHaveBeenCalled();
  controller.dispose();
});
