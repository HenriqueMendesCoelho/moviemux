import { afterEach, beforeEach, expect, test, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
  socket: undefined as any,
  io: vi.fn(),
}));
vi.mock('socket.io-client', () => ({ io: mocks.io }));
import { createCollectionRealtime } from '../../src/modules/ranking/composables/useCollectionRealtime';
import {
  collectionRealtimeScope,
  collectionRealtimeAck,
  collectionRealtimeEmpty,
} from '../../src/core/collection-realtime-contract';
const id = '00000000-0000-4000-8000-000000000001';
const other = '00000000-0000-4000-8000-000000000002';
function fakeSocket() {
  const handlers = new Map<string, (...args: any[]) => void>();
  const socket = {
    connected: false,
    auth: { csrf: 'fixture-csrf' },
    sendBuffer: [{ old: true }],
    receiveBuffer: [{ old: true }],
    on: vi.fn((name: string, cb: (...args: any[]) => void) => {
      handlers.set(name, cb);
      return socket;
    }),
    fire: (name: string, data?: unknown) => handlers.get(name)?.(data),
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
beforeEach(() => {
  vi.useFakeTimers();
  mocks.socket = fakeSocket();
  mocks.io.mockReset().mockReturnValue(mocks.socket);
});
afterEach(() => vi.useRealTimers());
const flush = async () => {
  await Promise.resolve();
  await Promise.resolve();
};
test('strict identifier-only protocol', () => {
  expect(collectionRealtimeScope({ collection_id: id })).toBe(id);
  expect(collectionRealtimeScope({ collection_id: other, score: 9 })).toBeNull();
  expect(collectionRealtimeScope({ collection_id: 'not-an-id' })).toBeNull();
  expect(collectionRealtimeAck({ ok: true })).toBe(true);
  expect(collectionRealtimeAck({ ok: true, collection_id: id })).toBe(false);
  expect(collectionRealtimeEmpty({})).toBe(true);
  expect(collectionRealtimeEmpty({ collection_id: id })).toBe(false);
});
test('one authenticated scope, coalesces visible invalidations, ignores unrelated scope and hidden tab', async () => {
  const refresh = vi.fn();
  let visible = true;
  const connection = createCollectionRealtime(id, 'fixture-csrf', refresh, () => visible);
  expect(mocks.io).toHaveBeenCalledExactlyOnceWith(
    '/collections',
    expect.objectContaining({ path: '/ws', autoConnect: false, auth: { csrf: 'fixture-csrf' } }),
  );
  await flush();
  expect(mocks.socket.emitWithAck).toHaveBeenCalledExactlyOnceWith('collection:subscribe', {
    collection_id: id,
  });
  mocks.socket.fire('collection:invalidate', { collection_id: other });
  mocks.socket.fire('collection:invalidate', { collection_id: id, score: 10 });
  await vi.advanceTimersByTimeAsync(200);
  expect(refresh).not.toHaveBeenCalled();
  mocks.socket.fire('collection:invalidate', { collection_id: id });
  mocks.socket.fire('collection:invalidate', { collection_id: id });
  await vi.advanceTimersByTimeAsync(200);
  expect(refresh).toHaveBeenCalledTimes(1);
  visible = false;
  mocks.socket.fire('collection:invalidate', { collection_id: id });
  await vi.advanceTimersByTimeAsync(200);
  expect(refresh).toHaveBeenCalledTimes(1);
  connection?.stop();
  expect(mocks.socket.emit).toHaveBeenCalledWith('collection:unsubscribe', {});
  expect(mocks.socket.auth).toEqual({});
  expect(mocks.socket.sendBuffer).toEqual([]);
  expect(mocks.socket.receiveBuffer).toEqual([]);
});
test('failed ack or obsolete scope cannot trigger refresh; reconnect reauthorizes once', async () => {
  const refresh = vi.fn();
  const ack = Promise.withResolvers<unknown>();
  mocks.socket.emitWithAck.mockReturnValueOnce(ack.promise);
  const connection = createCollectionRealtime(id, 'fixture-csrf', refresh, () => true);
  mocks.socket.fire('collection:invalidate', { collection_id: id });
  mocks.socket.fire('bridge:upstream', { connected: false });
  ack.resolve({ ok: true });
  await flush();
  await vi.advanceTimersByTimeAsync(200);
  expect(refresh).not.toHaveBeenCalled();
  mocks.socket.emitWithAck.mockResolvedValueOnce({ ok: false });
  mocks.socket.fire('bridge:upstream', { connected: true });
  await flush();
  mocks.socket.fire('collection:invalidate', { collection_id: id });
  await vi.advanceTimersByTimeAsync(200);
  expect(refresh).not.toHaveBeenCalled();
  mocks.socket.fire('bridge:upstream', { connected: true });
  await flush();
  await vi.advanceTimersByTimeAsync(200);
  expect(refresh).toHaveBeenCalledTimes(1);
  mocks.socket.fire('collection:invalidate', { collection_id: id });
  connection?.stop();
  await vi.advanceTimersByTimeAsync(200);
  expect(refresh).toHaveBeenCalledTimes(1);
});
test('no connection for invalid target or absent CSRF', () => {
  expect(createCollectionRealtime('bad', 'fixture-csrf', vi.fn())).toBeUndefined();
  expect(createCollectionRealtime(id, '', vi.fn())).toBeUndefined();
  expect(mocks.io).not.toHaveBeenCalled();
});
test('refresh burst during in-flight operation only schedules one follow-up', async () => {
  const pending = Promise.withResolvers<void>();
  const refresh = vi.fn().mockReturnValueOnce(pending.promise);
  const connection = createCollectionRealtime(id, 'fixture-csrf', refresh, () => true);
  await flush();
  mocks.socket.fire('collection:invalidate', { collection_id: id });
  await vi.advanceTimersByTimeAsync(200);
  mocks.socket.fire('collection:invalidate', { collection_id: id });
  mocks.socket.fire('collection:invalidate', { collection_id: id });
  expect(refresh).toHaveBeenCalledTimes(1);
  pending.resolve();
  await flush();
  await vi.advanceTimersByTimeAsync(200);
  expect(refresh).toHaveBeenCalledTimes(2);
  connection?.stop();
});

test('temporarily blocked current read retries without losing the invalidation', async () => {
  const refresh = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(undefined);
  const connection = createCollectionRealtime(id, 'fixture-csrf', refresh, () => true);
  await flush();
  mocks.socket.fire('collection:invalidate', { collection_id: id });
  await vi.advanceTimersByTimeAsync(180);
  expect(refresh).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(500);
  expect(refresh).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(3000);
  expect(refresh).toHaveBeenCalledTimes(2);
  connection?.stop();
});
test('blocked retry is bounded and canceled immediately on disconnect', async () => {
  const refresh = vi.fn().mockResolvedValue(false);
  const connection = createCollectionRealtime(id, 'fixture-csrf', refresh, () => true);
  await flush();
  mocks.socket.fire('collection:invalidate', { collection_id: id });
  await vi.advanceTimersByTimeAsync(3000);
  expect(refresh).toHaveBeenCalledTimes(6);
  mocks.socket.fire('collection:invalidate', { collection_id: id });
  await vi.advanceTimersByTimeAsync(180);
  expect(refresh).toHaveBeenCalledTimes(7);
  mocks.socket.fire('bridge:upstream', { connected: false });
  await vi.advanceTimersByTimeAsync(3000);
  expect(refresh).toHaveBeenCalledTimes(7);
  connection?.stop();
});
