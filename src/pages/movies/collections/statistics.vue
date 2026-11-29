<script setup lang="ts">
import { onMounted } from 'vue';
import PreferredCollectionService from '~/modules/ranking/services/PreferredCollectionService';
import { useUserStore } from '~/core/stores/UserStore';
import BaseSkeleton from '~/core/components/BaseSkeleton.vue';
definePageMeta({ name: 'collection-statistics-start', layout: 'default', roles: ['ADM', 'USER'] });
const user = useUserStore();
onMounted(async () => {
  const generation = user.user.generation;
  let destination = '/movies/collections';
  try {
    const id = await PreferredCollectionService.read();
    if (id) destination += '/' + id + '/statistics';
  } catch {
    /* The directory is always a safe fallback. */
  }
  if (user.user.isLoged && generation === user.user.generation)
    await navigateTo(destination, { replace: true });
});
</script>
<template>
  <div class="mm-container"><BaseSkeleton shape="block" height="180px" /></div>
</template>
