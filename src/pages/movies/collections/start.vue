<script setup lang="ts">
import { onMounted } from 'vue';
import PreferredCollectionService from '~/modules/ranking/services/PreferredCollectionService';
import { useUserStore } from '~/core/stores/UserStore';
import BaseSkeleton from '~/core/components/BaseSkeleton.vue';
definePageMeta({ name: 'collection-start', layout: 'default', roles: ['ADM', 'USER'] });
const user = useUserStore();
onMounted(async () => {
  const generation = user.user.generation;
  let destination = '/movies/collections';
  try {
    const id = await PreferredCollectionService.read();
    if (id) destination += '/' + id;
  } catch {
    /* The directory remains available when preferences cannot load. */
  }
  if (generation === user.user.generation && user.user.isLoged)
    await navigateTo(destination, { replace: true });
});
</script>
<template>
  <div style="padding: 32px"><BaseSkeleton shape="block" height="180px" /></div>
</template>
