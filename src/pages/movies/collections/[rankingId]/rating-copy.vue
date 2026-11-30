<script setup lang="ts">
import View from '~/modules/ranking/views/RankingRatingBatchCopyView.vue';
definePageMeta({ name: 'collection-rating-copy', layout: 'default', roles: ['ADM', 'USER'] });
const route = useRoute();
</script>
<template>
  <View :ranking-id="String(route.params.rankingId || '')" />
</template>
