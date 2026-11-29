<script setup lang="ts">
import View from '~/modules/ranking/views/RankingDetailView.vue';
definePageMeta({ name: 'collection-film', layout: 'default', roles: ['ADM', 'USER'] });
const route = useRoute();
</script>
<template>
  <View
    :ranking-id="String(route.params.rankingId || '')"
    :entry-id="String(route.params.entryId || '')"
  />
</template>
