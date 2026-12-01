import { io } from 'socket.io-client';
import {
  recommendationRealtimeAck,
  recommendationRealtimeEmpty,
  recommendationRealtimeUpstreamReady,
} from '~/core/recommendation-realtime-contract';

/** One fixed private subscription. REST remains authoritative for every event. */
export function createRecommendationRealtime(
  csrf: string,
  refresh: () => void | Promise<void>,
  visible = () => document.visibilityState === 'visible',
) {
  if (!csrf) return undefined;
  const socket = io('/recommendations', {
    path: '/ws',
    autoConnect: false,
    forceNew: true,
    auth: { csrf },
    reconnectionDelay: 500,
    reconnectionDelayMax: 5_000,
  });
  let live = true;
  let ready = false;
  let epoch = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let refreshing = false;
  let pending = false;

  function invalidate() {
    epoch++;
    ready = false;
    clearTimeout(timer);
    timer = undefined;
    pending = false;
  }

  function schedule() {
    if (!live || !ready || !visible()) return;
    pending = true;
    if (timer || refreshing) return;
    timer = setTimeout(async () => {
      timer = undefined;
      if (!live || !ready || !visible()) {
        pending = false;
        return;
      }
      pending = false;
      refreshing = true;
      try {
        await refresh();
      } catch {
        // Periodic, focus and manual REST reads remain the fallback.
      } finally {
        refreshing = false;
        if (pending) schedule();
      }
    }, 180);
  }

  async function subscribe() {
    if (!live || !socket.connected) return;
    invalidate();
    const attempt = epoch;
    try {
      const ack: unknown = await socket.timeout(5_000).emitWithAck('recommendations:subscribe', {});
      if (!live || !socket.connected || attempt !== epoch || !recommendationRealtimeAck(ack))
        return;
      ready = true;
      // Reconcile after every acknowledged connection, including the initial
      // handoff gap between the first REST read and subscription.
      schedule();
    } catch {
      // No positive current ACK means no realtime refresh.
    }
  }

  function stop() {
    if (!live) return;
    live = false;
    invalidate();
    if (socket.connected) socket.emit('recommendations:unsubscribe', {});
    socket.removeAllListeners();
    socket.sendBuffer = [];
    socket.receiveBuffer = [];
    socket.auth = {};
    socket.disconnect();
  }

  socket.on('connect', () => void subscribe());
  socket.on('disconnect', invalidate);
  socket.on('connect_error', invalidate);
  socket.on('bridge:session-ended', stop);
  socket.on('bridge:upstream', (state: unknown) => {
    if (recommendationRealtimeUpstreamReady(state)) void subscribe();
    else invalidate();
  });
  socket.on('recommendations:invalidate', (value: unknown) => {
    if (recommendationRealtimeEmpty(value)) schedule();
  });
  socket.connect();
  return { stop };
}
