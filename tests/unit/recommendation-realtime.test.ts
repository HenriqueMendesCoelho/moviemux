import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import {
  recommendationRealtimeAck,
  recommendationRealtimeEmpty,
  recommendationRealtimeEnabled,
  recommendationRealtimeUpstreamReady,
} from '../../src/core/recommendation-realtime-contract';
const mocks = vi.hoisted(() => ({ io: vi.fn() }));
vi.mock('socket.io-client', () => ({ io: mocks.io }));
import { createRecommendationRealtime } from '../../src/modules/recommendations/realtime';

type Handler = (value?: unknown) => void;
function fakeSocket() {
  const handlers = new Map<string, Handler>();
  const socket = {
    connected: false,
    auth: { csrf: 'fixture' },
    sendBuffer: [{ old: true }] as unknown[],
    receiveBuffer: [{ old: true }] as unknown[],
    on: vi.fn((name: string, handler: Handler) => {
      handlers.set(name, handler);
      return socket;
    }),
    fire: (name: string, value?: unknown) => handlers.get(name)?.(value),
    timeout: vi.fn(() => socket),
    emitWithAck: vi.fn().mockResolvedValue({ ok: true }),
    emit: vi.fn(),
    removeAllListeners: vi.fn(() => handlers.clear()),
    connect: vi.fn(() => {
      socket.connected = true;
      handlers.get('connect')?.();
    }),
    disconnect: vi.fn(() => {
      socket.connected = false;
    }),
  };
  return socket;
}
let socket: ReturnType<typeof fakeSocket>;
beforeEach(() => {
  vi.useFakeTimers();
  socket = fakeSocket();
  mocks.io.mockReset().mockReturnValue(socket);
});
afterEach(() => vi.useRealTimers());
async function flush() {
  await Promise.resolve();
  await Promise.resolve();
}

test('recommendation realtime is default disabled and accepts only exact empty JSON hints or fixed ACK', () => {
  expect(recommendationRealtimeEnabled(undefined)).toBe(false);
  expect(recommendationRealtimeEnabled(false)).toBe(false);
  expect(recommendationRealtimeEnabled('false')).toBe(false);
  expect(recommendationRealtimeEnabled('true')).toBe(true);
  expect(recommendationRealtimeEnabled(true)).toBe(true);
  expect(recommendationRealtimeEmpty({})).toBe(true);
  for (const value of [null, '', [], new Date(), { note: 'not empty' }])
    expect(recommendationRealtimeEmpty(value)).toBe(false);
  expect(recommendationRealtimeAck({ ok: true })).toBe(true);
  expect(recommendationRealtimeAck({ ok: false })).toBe(false);
  expect(recommendationRealtimeAck({ ok: true, extra: 1 })).toBe(false);
  expect(recommendationRealtimeUpstreamReady({ connected: true })).toBe(true);
  expect(recommendationRealtimeUpstreamReady({ connected: true, extra: 1 })).toBe(false);
});

test('fixed authenticated namespace sends no selector, positive ack catches up and coalesces empty hints', async () => {
  const refresh = vi.fn();
  const connection = createRecommendationRealtime('fixture', refresh, () => true);
  expect(mocks.io).toHaveBeenCalledExactlyOnceWith(
    '/recommendations',
    expect.objectContaining({ path: '/ws', autoConnect: false, auth: { csrf: 'fixture' } }),
  );
  await flush();
  expect(socket.emitWithAck).toHaveBeenCalledExactlyOnceWith('recommendations:subscribe', {});
  socket.fire('recommendations:invalidate', {});
  socket.fire('recommendations:invalidate', {});
  await vi.advanceTimersByTimeAsync(180);
  expect(refresh).toHaveBeenCalledOnce();
  socket.fire('recommendations:invalidate', { content: 'not a hint' });
  socket.fire('recommendations:invalidate', null);
  await vi.advanceTimersByTimeAsync(180);
  expect(refresh).toHaveBeenCalledOnce();
  socket.fire('recommendations:invalidate', {});
  socket.fire('recommendations:invalidate', {});
  await vi.advanceTimersByTimeAsync(180);
  expect(refresh).toHaveBeenCalledTimes(2);
  connection?.stop();
  expect(socket.emit).toHaveBeenCalledWith('recommendations:unsubscribe', {});
  expect(socket.auth).toEqual({});
  expect(socket.sendBuffer).toEqual([]);
  expect(socket.receiveBuffer).toEqual([]);
});

test('pending and failed acknowledgements never refresh; reconnect requires positive current acknowledgement', async () => {
  const refresh = vi.fn();
  const old = Promise.withResolvers<unknown>();
  socket.emitWithAck.mockReturnValueOnce(old.promise);
  const connection = createRecommendationRealtime('fixture', refresh, () => true);
  socket.fire('recommendations:invalidate', {});
  socket.fire('bridge:upstream', { connected: false });
  old.resolve({ ok: true });
  await flush();
  await vi.advanceTimersByTimeAsync(180);
  expect(refresh).not.toHaveBeenCalled();
  socket.emitWithAck.mockResolvedValueOnce({ ok: false });
  socket.fire('bridge:upstream', { connected: true });
  await flush();
  socket.fire('recommendations:invalidate', {});
  await vi.advanceTimersByTimeAsync(180);
  expect(refresh).not.toHaveBeenCalled();
  socket.fire('bridge:upstream', { connected: true });
  await flush();
  await vi.advanceTimersByTimeAsync(180);
  expect(refresh).toHaveBeenCalledOnce();
  socket.fire('recommendations:invalidate', {});
  socket.fire('bridge:session-ended');
  await vi.advanceTimersByTimeAsync(180);
  expect(refresh).toHaveBeenCalledOnce();
  expect(socket.disconnect).toHaveBeenCalledOnce();
  connection?.stop();
});

test('an invalidation during an in-flight refresh coalesces into one follow-up; hidden document retains REST fallback', async () => {
  let visible = true;
  const first = Promise.withResolvers<void>();
  const refresh = vi.fn().mockReturnValueOnce(first.promise);
  const connection = createRecommendationRealtime('fixture', refresh, () => visible);
  await flush();
  await vi.advanceTimersByTimeAsync(180);
  expect(refresh).toHaveBeenCalledOnce();
  socket.fire('recommendations:invalidate', {});
  socket.fire('recommendations:invalidate', {});
  first.resolve();
  await flush();
  await vi.advanceTimersByTimeAsync(180);
  expect(refresh).toHaveBeenCalledTimes(2);
  visible = false;
  socket.fire('recommendations:invalidate', {});
  await vi.advanceTimersByTimeAsync(180);
  expect(refresh).toHaveBeenCalledTimes(2);
  connection?.stop();
});

test('missing CSRF never starts a connection', () => {
  expect(createRecommendationRealtime('', vi.fn())).toBeUndefined();
  expect(mocks.io).not.toHaveBeenCalled();
});
