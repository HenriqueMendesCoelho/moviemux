<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { useUserStore } from '~/core/stores/UserStore';
import { useProgressionStore } from '../utils/progressionStore';
import AccountIdentityBadges from './AccountIdentityBadges.vue';

const props = defineProps<{ showName?: boolean }>();
const session = useUserStore();
const store = useProgressionStore();
const badge = computed(() =>
  session.user.isLoged && store.data
    ? {
        highest_level_badge: store.data.highest_level_badge,
        legacy_badge: store.data.legacy_badge,
      }
    : undefined,
);
const name = computed(() => (session.user.isLoged && props.showName ? session.user.name : ''));
let mounted = false;
onMounted(() => {
  mounted = true;
  void store.ensure();
});
watch(
  () => [session.user.generation, session.user.id, session.user.isLoged],
  () => {
    if (mounted) void store.ensure();
  },
  { flush: 'post' },
);
onBeforeUnmount(() => {
  mounted = false;
});
defineExpose({ refresh: store.refresh });
</script>

<template>
  <span v-if="name || badge?.highest_level_badge || badge?.legacy_badge" class="mm-self-identity">
    <span v-if="name" class="mm-self-identity-name">{{ name }}</span>
    <AccountIdentityBadges :badge="badge" />
  </span>
</template>

<style scoped>
.mm-self-identity {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.25rem;
  min-width: 0;
  max-width: 100%;
  vertical-align: middle;
}
.mm-self-identity-name {
  min-width: 0;
  overflow-wrap: anywhere;
}
</style>
