import { computed, inject, onBeforeUnmount, onMounted, provide, readonly, ref, watch } from 'vue';
import type { InjectionKey, Ref } from 'vue';
import { useUserStore } from '~/core/stores/UserStore';
import { RecommendationService } from './service';

type RecommendationUnread = {
  count: Readonly<Ref<number | null>>;
  refresh: () => Promise<void>;
};

const unreadKey: InjectionKey<RecommendationUnread> = Symbol('recommendation-unread');

export function recommendationSessionKey(user: ReturnType<typeof useUserStore>) {
  return user.user.isLoged && user.user.id && user.user.generation
    ? user.user.id + ':' + user.user.generation
    : '';
}

export function useRecommendationUnread(): RecommendationUnread {
  return inject(unreadKey, { count: readonly(ref(null)), refresh: async () => {} });
}

export function provideRecommendationUnread() {
  const user = useUserStore();
  const session = computed(() => recommendationSessionKey(user));
  const count = ref<number | null>(null);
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
  onMounted(() => {
    mounted = true;
    refreshVisible();
    window.addEventListener('focus', refreshVisible);
    document.addEventListener('visibilitychange', refreshVisible);
    timer = setInterval(refreshVisible, 30_000);
  });
  onBeforeUnmount(() => {
    mounted = false;
    reset();
    window.removeEventListener('focus', refreshVisible);
    document.removeEventListener('visibilitychange', refreshVisible);
    clearInterval(timer);
  });

  const state = { count: readonly(count), refresh };
  provide(unreadKey, state);
  return state;
}
