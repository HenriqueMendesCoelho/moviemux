import { shallowRef, ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { useUserStore } from '~/core/stores/UserStore';
import { ProgressionService } from '../services/ProgressionService';
import type { Navigation, Progression } from './progressionContract';

export const useProgressionStore = defineStore('account-progression', () => {
  const session = useUserStore();
  const data = shallowRef<Progression>();
  const loading = ref(false);
  const error = ref(false);
  let request = 0;
  let navigationRequest = 0;
  let appliedNavigation = 0;
  function authenticated(generation: string) {
    return Boolean(generation && session.user.generation === generation && session.user.isLoged);
  }
  watch(
    () => [session.user.generation, session.user.isLoged],
    () => {
      request++;
      data.value = undefined;
      navigationRequest = 0;
      appliedNavigation = 0;
      loading.value = false;
      error.value = false;
    },
    { flush: 'sync' },
  );
  async function load() {
    const generation = session.user.generation;
    if (!authenticated(generation)) return;
    const index = ++request;
    loading.value = true;
    error.value = false;
    try {
      const value = await ProgressionService.get();
      if (authenticated(generation) && request === index) data.value = value;
    } catch {
      if (authenticated(generation) && request === index) error.value = true;
    } finally {
      if (authenticated(generation) && request === index) loading.value = false;
    }
  }
  async function navigate(action: Navigation) {
    const generation = session.user.generation;
    if (!authenticated(generation)) return;
    const index = ++navigationRequest;
    try {
      const value = await ProgressionService.navigate(action);
      const incoming = BigInt(value.total_xp.replace('.', ''));
      const current = data.value && BigInt(data.value.total_xp.replace('.', ''));
      if (
        authenticated(generation) &&
        (current === undefined ||
          incoming > current ||
          (incoming === current && index >= appliedNavigation))
      ) {
        appliedNavigation = Math.max(index, appliedNavigation);
        // An older GET must not overwrite the result of a completed write.
        request++;
        data.value = value;
        loading.value = false;
        error.value = false;
      }
    } catch {
      // Exploration is non-blocking and never retried. Profile itself can load.
    }
  }
  return { data, loading, error, load, navigate };
});
