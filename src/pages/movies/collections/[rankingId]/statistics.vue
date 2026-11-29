<script setup lang="ts">
import View from '~/modules/ranking/views/CollectionStatisticsView.vue';
definePageMeta({ name: 'collection-statistics', layout: 'default', roles: ['ADM', 'USER'] });
const route = useRoute();
</script>
<template>
  <View :ranking-id="String(route.params.rankingId || '')" />
</template>
