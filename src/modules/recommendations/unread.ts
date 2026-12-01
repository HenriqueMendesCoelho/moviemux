import {
  computed,
  inject,
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  readonly,
  ref,
  watch,
} from 'vue';
import type { InjectionKey, Ref } from 'vue';
import { useUserStore } from '~/core/stores/UserStore';
import { RecommendationService } from './service';
import { createRecommendationRealtime } from './realtime';
import { recommendationRealtimeEnabled } from '~/core/recommendation-realtime-contract';

type RecommendationUnread = {
  count: Readonly<Ref<number | null>>;
  revision: Readonly<Ref<number>>;
  refresh: () => Promise<void>;
};

const unreadKey: InjectionKey<RecommendationUnread> = Symbol('recommendation-unread');

export function recommendationSessionKey(user: ReturnType<typeof useUserStore>) {
  return user.user.isLoged && user.user.id && user.user.generation
    ? user.user.id + ':' + user.user.generation
    : '';
}

export function useRecommendationUnread(): RecommendationUnread {
  return inject(unreadKey, {
    count: readonly(ref(null)),
    revision: readonly(ref(0)),
    refresh: async () => {},
  });
}

export function provideRecommendationUnread() {
  const user = useUserStore();
  const session = computed(() => recommendationSessionKey(user));
  const count = ref<number | null>(null);
  const revision = ref(0);
  const realtimeEnabled = recommendationRealtimeEnabled(
    useRuntimeConfig().public.recommendationRealtimeEnabled,
  );
  let connection: ReturnType<typeof createRecommendationRealtime>;
  let socketKey = '';
  let socketRevision = 0;
  let mounted = false;
  let generation = 0;
  let pending = false;
  let queued = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  async function refresh() {
    const key = session.value;
    if (!mounted || !key) return;
    if (pending) {
      queued = true;
      return;
    }
    const current = ++generation;
    pending = true;
    try {
      const result = await RecommendationService.unreadCount();
      if (mounted && key === session.value && current === generation) count.value = result;
    } catch {
      // A failed poll is not confirmation that there are no unread items.
      if (mounted && key === session.value && current === generation) count.value = null;
    } finally {
      if (mounted && current === generation) {
        pending = false;
        if (queued) {
          queued = false;
          void refresh();
        }
      }
    }
  }

  function refreshVisible() {
    if (document.visibilityState !== 'hidden') void refresh();
  }

  function stopRealtime() {
    socketKey = '';
    connection?.stop();
    connection = undefined;
  }

  function restartRealtime() {
    const key = session.value;
    const csrf = user.csrfToken;
    if (!mounted || !realtimeEnabled || !key || !csrf) {
      stopRealtime();
      return;
    }
    const identity = key + ':' + csrf;
    if (socketKey === identity && connection) return;
    stopRealtime();
    socketKey = identity;
    connection = createRecommendationRealtime(csrf, async () => {
      if (!mounted || socketKey !== identity || session.value !== key) return;
      revision.value++;
      await refresh();
    });
  }

  function reset() {
    generation++;
    pending = false;
    queued = false;
    count.value = null;
  }

  watch(
    session,
    () => {
      reset();
      if (mounted) refreshVisible();
    },
    { flush: 'sync' },
  );
  watch(
    [session, () => user.csrfToken],
    () => {
      stopRealtime();
      const attempt = ++socketRevision;
      // Session and CSRF are replaced together, but their synchronous store
      // assignments may be observed separately. Never reconnect between them.
      void nextTick(() => {
        if (attempt === socketRevision) restartRealtime();
      });
    },
    { flush: 'sync' },
  );
  onMounted(() => {
    mounted = true;
    restartRealtime();
    refreshVisible();
    window.addEventListener('focus', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    timer = setInterval(refreshVisible, 30_000);
  });
  onBeforeUnmount(() => {
    mounted = false;
    socketRevision++;
    stopRealtime();
    reset();
    window.removeEventListener('focus', refreshVisible);
    document.removeEventListener('visibilitychange', refreshVisible);
    clearInterval(timer);
  });

  const state = { count: readonly(count), revision: readonly(revision), refresh };
  provide(unreadKey, state);
  return state;
}
