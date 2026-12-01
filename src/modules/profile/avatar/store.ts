import { computed, ref, shallowRef, watch } from 'vue';
import { defineStore } from 'pinia';
import { useUserStore } from '~/core/stores/UserStore';
import { AvatarService } from './service';
import { avatarFeatureEnabled, type AvatarMime, type AvatarState } from './contract';

type MutationResult =
  'confirmed' | 'reconciled' | 'uncertain' | 'invalid' | 'size' | 'rate' | 'blocked' | 'stale';
export const useOwnAvatarStore = defineStore('own-profile-avatar', () => {
  const user = useUserStore();
  const enabled = avatarFeatureEnabled(useRuntimeConfig().public.profileAvatarEnabled);
  const data = shallowRef<AvatarState>();
  const loading = ref(false),
    writing = ref(false),
    error = ref(false),
    uncertain = ref(false);
  const avatarUrl = computed(() =>
    enabled && user.user.isLoged && data.value?.enabled ? data.value.avatar_url : null,
  );
  let index = 0,
    pending: Promise<void> | undefined;
  const current = (generation: string, account: string, epoch: number) =>
    enabled &&
    Boolean(generation) &&
    user.user.isLoged &&
    user.user.generation === generation &&
    user.user.id === account &&
    index === epoch;
  watch(
    () => [user.user.generation, user.user.id, user.user.isLoged],
    () => {
      index++;
      pending = undefined;
      data.value = undefined;
      loading.value = writing.value = error.value = uncertain.value = false;
    },
    { flush: 'sync' },
  );
  function load(): Promise<void> {
    const generation = user.user.generation,
      account = user.user.id;
    if (!enabled || !generation || !user.user.isLoged || writing.value) return Promise.resolve();
    if (pending) return pending;
    const epoch = ++index;
    loading.value = true;
    error.value = false;
    const task = (async () => {
      try {
        const result = await AvatarService.get();
        if (current(generation, account, epoch)) {
          data.value = result;
          uncertain.value = false;
        }
      } catch {
        if (current(generation, account, epoch)) error.value = true;
      } finally {
        if (current(generation, account, epoch)) loading.value = false;
      }
    })();
    pending = task;
    void task.then(() => {
      if (pending === task) pending = undefined;
    });
    return task;
  }
  function ensure() {
    return data.value ? Promise.resolve() : load();
  }
  async function mutate(operation: () => Promise<AvatarState>): Promise<MutationResult> {
    if (!enabled || !user.user.isLoged || !data.value?.enabled || writing.value || uncertain.value)
      return 'blocked';
    const generation = user.user.generation,
      account = user.user.id,
      epoch = ++index;
    pending = undefined;
    loading.value = false;
    writing.value = true;
    error.value = false;
    try {
      const receipt = await operation();
      if (!current(generation, account, epoch)) return 'stale';
      data.value = receipt;
      return 'confirmed';
    } catch (e) {
      if (!current(generation, account, epoch)) return 'stale';
      const response = (
        e as { response?: { status?: number; data?: { data?: { code?: unknown } } } }
      )?.response;
      const status = response?.status;
      if (status === 413) return 'size';
      if (status === 400) return 'invalid';
      if (status === 429 && response?.data?.data?.code === 'avatar.rate_limit') return 'rate';
      // An unknown write outcome never retries or erases the prior confirmed
      // image. Authoritative reread is required before another explicit write.
      try {
        const state = await AvatarService.get();
        if (!current(generation, account, epoch)) return 'stale';
        data.value = state;
        return 'reconciled';
      } catch {
        if (!current(generation, account, epoch)) return 'stale';
        uncertain.value = true;
        return 'uncertain';
      }
    } finally {
      if (current(generation, account, epoch)) writing.value = false;
    }
  }
  const upload = (file: File, mime: AvatarMime) => mutate(() => AvatarService.upload(file, mime));
  const remove = () => mutate(() => AvatarService.remove());
  return {
    enabled,
    data,
    avatarUrl,
    loading,
    writing,
    error,
    uncertain,
    load,
    ensure,
    upload,
    remove,
  };
});
