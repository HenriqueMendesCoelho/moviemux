import {
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  nextTick,
  watch,
  type ComputedRef,
} from 'vue';
import { io } from 'socket.io-client';
import {
  collectionRealtimeAck,
  collectionRealtimeId,
  collectionRealtimeScope,
} from '~/core/collection-realtime-contract';
import { useUserStore } from '~/core/stores/UserStore';

export function createCollectionRealtime(
  id: string,
  csrf: string,
  refresh: () => void | boolean | Promise<void | boolean>,
  visible = () => document.visibilityState === 'visible',
) {
  if (!collectionRealtimeId(id) || !csrf) return undefined;
  const socket = io('/collections', {
    path: '/ws',
    autoConnect: false,
    forceNew: true,
    auth: { csrf },
    reconnectionDelay: 500,
    reconnectionDelayMax: 5_000,
  });
  let live = true;
  let ready = false;
  let everReady = false;
  let epoch = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let refreshing = false;
  let pending = false;
  let retries = 0;
  const maxRetries = 5;
  function cancelPending() {
    clearTimeout(timer);
    timer = undefined;
    pending = false;
    retries = 0;
  }
  function schedule(fresh = true) {
    if (!live || !ready || !visible()) return;
    if (fresh) retries = 0;
    pending = true;
    if (timer || refreshing) return;
    timer = setTimeout(
      async () => {
        timer = undefined;
        if (!live || !ready || !visible()) {
          pending = false;
          return;
        }
        pending = false;
        refreshing = true;
        const attempt = epoch;
        try {
          const accepted = await refresh();
          if (
            accepted === false &&
            live &&
            ready &&
            visible() &&
            attempt === epoch &&
            retries < maxRetries
          ) {
            retries++;
            pending = true;
          } else if (accepted !== false) retries = 0;
        } catch {
          // REST owns visible error/revocation state; polling remains the fallback.
        } finally {
          refreshing = false;
          if (pending) schedule(false);
        }
      },
      retries > 0 ? 500 : 180,
    );
  }
  function invalidate() {
    epoch++;
    ready = false;
    cancelPending();
  }
  async function subscribe(recovery = false) {
    if (!live || !socket.connected) return;
    invalidate();
    const attempt = epoch;
    try {
      const ack: unknown = await socket
        .timeout(5_000)
        .emitWithAck('collection:subscribe', { collection_id: id });
      if (!live || !socket.connected || attempt !== epoch || !collectionRealtimeAck(ack)) return;
      ready = true;
      if (recovery || everReady) schedule();
      everReady = true;
    } catch {
      // No acknowledgement means no authorized scope. Polling remains active.
    }
  }
  function stop() {
    if (!live) return;
    live = false;
    invalidate();
    if (socket.connected) socket.emit('collection:unsubscribe', {});
    socket.removeAllListeners();
    socket.sendBuffer = [];
    socket.receiveBuffer = [];
    socket.auth = {};
    socket.disconnect();
  }
  socket.on('connect', () => void subscribe(everReady));
  socket.on('disconnect', invalidate);
  socket.on('connect_error', invalidate);
  socket.on('bridge:session-ended', stop);
  socket.on('bridge:upstream', (state: unknown) => {
    if (
      state &&
      typeof state === 'object' &&
      Object.keys(state).length === 1 &&
      'connected' in state &&
      state.connected === true
    )
      void subscribe(true);
    else invalidate();
  });
  socket.on('collection:invalidate', (value: unknown) => {
    if (collectionRealtimeScope(value) === id) schedule();
  });
  socket.connect();
  return { stop };
}

/** One disposable subscription per mounted authorized, private collection view. */
export function useCollectionRealtime(
  target: ComputedRef<string | null>,
  refresh: () => void | boolean | Promise<void | boolean>,
) {
  const user = useUserStore();
  let mounted = false;
  let visiblePage = true;
  let current = '';
  let revision = 0;
  let connection: ReturnType<typeof createCollectionRealtime>;
  function stop() {
    connection?.stop();
    connection = undefined;
    current = '';
  }
  function restart() {
    const id = target.value;
    const csrf = user.csrfToken;
    const generation = user.user.generation;
    if (!mounted || !visiblePage || !user.user.isLoged || !id || !csrf || !generation) {
      stop();
      return;
    }
    const key = id + ':' + generation + ':' + csrf;
    if (key === current && connection) return;
    stop();
    current = key;
    connection = createCollectionRealtime(id, csrf, refresh);
  }
  watch(
    [target, () => user.user.generation, () => user.user.isLoged, () => user.csrfToken],
    () => {
      stop();
      const attempt = ++revision;
      void nextTick(() => {
        if (attempt === revision) restart();
      });
    },
    { flush: 'sync' },
  );
  onMounted(() => {
    mounted = true;
    restart();
  });
  onActivated(() => {
    visiblePage = true;
    restart();
  });
  onDeactivated(() => {
    visiblePage = false;
    stop();
  });
  onBeforeUnmount(() => {
    mounted = false;
    revision++;
    stop();
  });
}
