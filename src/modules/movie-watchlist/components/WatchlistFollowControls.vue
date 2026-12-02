<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import BaseIcon from 'src/core/components/BaseIcon.vue';
import { useUserStore } from 'src/core/stores/UserStore';
import { WatchlistFollowService } from '../services/WatchlistFollowService';
import type { FollowStatus } from '../follow-contract';
const props = defineProps<{ listId: string }>();
const { t } = useI18n();
const nuxt = useNuxtApp();
const userStore = useUserStore();
const state = ref<FollowStatus>();
const loading = ref(false);
const busy = ref(false);
const error = ref(false);
const scope = computed(() =>
  JSON.stringify([
    props.listId,
    userStore.user.id,
    userStore.user.generation,
    userStore.user.isLoged,
  ]),
);
let generation = 0;
let mounted = false;
function reset() {
  generation++;
  state.value = undefined;
  loading.value = false;
  busy.value = false;
  error.value = false;
}
async function load() {
  if (!mounted || !userStore.user.isLoged || busy.value) return;
  const key = scope.value;
  const version = ++generation;
  loading.value = true;
  error.value = false;
  state.value = undefined;
  try {
    const result = await nuxt.runWithContext(() => WatchlistFollowService.status(props.listId));
    if (mounted && key === scope.value && version === generation) state.value = result;
  } catch {
    if (mounted && key === scope.value && version === generation) error.value = true;
  } finally {
    if (mounted && key === scope.value && version === generation) loading.value = false;
  }
}
async function change(action: 'follow' | 'unfollow' | 'mute') {
  if (!state.value || busy.value || !userStore.user.isLoged) return;
  const key = scope.value;
  const version = ++generation;
  busy.value = true;
  error.value = false;
  const current = () => mounted && key === scope.value && version === generation;
  try {
    if (action === 'unfollow') {
      await nuxt.runWithContext(() => WatchlistFollowService.unfollow(props.listId));
      if (current()) state.value = { following: false, muted: false };
    } else {
      const next = await nuxt.runWithContext(() =>
        WatchlistFollowService.follow(
          props.listId,
          action === 'mute' ? !state.value!.muted : undefined,
        ),
      );
      if (current()) state.value = next;
    }
  } catch {
    if (current()) {
      state.value = undefined;
      error.value = true;
    }
  } finally {
    if (current()) busy.value = false;
  }
}
onMounted(() => {
  mounted = true;
  void load();
});
onBeforeUnmount(() => {
  mounted = false;
  generation++;
});
watch(scope, () => {
  reset();
  void load();
});
</script>
<template>
  <div class="mm-follow-actions" aria-live="polite">
    <span v-if="loading" class="mm-follow-muted">{{ t('library.followStatusLoading') }}</span>
    <template v-else-if="state">
      <button
        v-if="!state.following"
        class="mm-button mm-button-primary"
        type="button"
        :disabled="busy"
        @click="change('follow')"
      >
        <BaseIcon name="plus" />{{ t('library.follow') }}
      </button>
      <template v-else>
        <button
          class="mm-button mm-follow-active"
          type="button"
          :disabled="busy"
          @click="change('unfollow')"
          :aria-label="t('library.unfollow')"
        >
          <BaseIcon name="check" />{{ t('library.following') }}
        </button>
        <button
          class="mm-button"
          type="button"
          :disabled="busy"
          :aria-pressed="state.muted"
          @click="change('mute')"
        >
          <BaseIcon :name="state.muted ? 'eye-off' : 'eye'" />{{
            t(state.muted ? 'library.unmuteFollow' : 'library.muteFollow')
          }}
        </button>
      </template>
    </template>
    <div v-if="error" class="mm-follow-muted" role="alert">
      {{ t('library.followFailed') }}
      <button class="mm-button" type="button" @click="load">{{ t('library.retry') }}</button>
    </div>
  </div>
</template>
<style scoped>
.mm-follow-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  min-width: 0;
}
.mm-follow-actions button {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  max-width: 100%;
  white-space: nowrap;
}
.mm-follow-active {
  border-color: var(--mm-tint-border);
  background: var(--mm-tint);
  color: var(--mm-accent, var(--mm-text));
}
.mm-follow-muted {
  font-size: 0.85rem;
  color: var(--mm-muted);
}
</style>
