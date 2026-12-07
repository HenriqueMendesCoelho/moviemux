<script setup lang="ts">
import RouletteView from '~/modules/roulette/RouletteView.vue';
definePageMeta({
  name: 'collection-roulette',
  layout: 'default',
  roles: ['ADM', 'USER'],
  key: (route) => String(route.params.rankingId),
});
const route = useRoute();
</script>
<template><RouletteView :collection-id="String(route.params.rankingId || '')" /></template>
