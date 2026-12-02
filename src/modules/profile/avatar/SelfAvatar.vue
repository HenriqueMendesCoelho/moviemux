<script setup lang="ts">
import { onMounted, onBeforeUnmount, watch } from 'vue';
import { useUserStore } from '~/core/stores/UserStore';
import AccountAvatar from '~/core/components/AccountAvatar.vue';
import { useOwnAvatarStore } from './store';
const user = useUserStore(),
  avatar = useOwnAvatarStore();
let mounted = false;
onMounted(() => {
  mounted = true;
  void avatar.ensure();
});
watch(
  () => [user.user.generation, user.user.id, user.user.isLoged],
  () => {
    if (mounted) void avatar.ensure();
  },
  { flush: 'post' },
);
onBeforeUnmount(() => {
  mounted = false;
});
</script>
<template>
  <AccountAvatar :name="user.user.name" :avatar-url="avatar.avatarUrl" :preview="false" />
</template>
