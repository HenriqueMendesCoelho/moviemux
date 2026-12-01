<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useUserStore } from '~/core/stores/UserStore';
import { avatarFeatureEnabled, avatarSource } from '~/modules/profile/avatar/contract';
const props = defineProps<{ name?: string | null; avatarUrl?: string | null }>();
const user = useUserStore();
const enabled = avatarFeatureEnabled(useRuntimeConfig().public.profileAvatarEnabled);
const failed = ref(false);
const source = computed(() =>
  enabled && user.user.isLoged ? avatarSource(props.avatarUrl) : undefined,
);
watch(
  () => [source.value, user.user.generation],
  () => {
    failed.value = false;
  },
  { flush: 'sync' },
);
const initials = computed(
  () =>
    (props.name ?? '')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((v) => Array.from(v)[0] ?? '')
      .join('')
      .toUpperCase() || 'M',
);
</script>
<template>
  <span
    class="mm-avatar mm-account-avatar"
    :class="{ 'mm-avatar-enabled': enabled }"
    aria-hidden="true"
  >
    <img
      v-if="source && !failed"
      :src="source"
      alt=""
      loading="lazy"
      referrerpolicy="no-referrer"
      @error="failed = true"
    />
    <span v-else>{{ initials }}</span>
  </span>
</template>
<style scoped>
.mm-account-avatar {
  display: inline-grid;
  place-items: center;
  overflow: hidden;
  flex-shrink: 0;
  position: relative;
  background: var(--mm-tint, var(--mm-raised));
  color: var(--mm-link);
}
.mm-account-avatar.mm-avatar-enabled {
  border-radius: 10px;
}
.mm-account-avatar img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: inherit;
}
</style>
