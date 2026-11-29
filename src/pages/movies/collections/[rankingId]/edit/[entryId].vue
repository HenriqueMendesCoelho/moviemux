<script setup lang="ts">
import View from '~/modules/ranking/views/CollectionCatalogEditView.vue';
definePageMeta({ name: 'collection-edit', layout: 'default', roles: ['ADM'] });
const route = useRoute();
</script>
<template>
  <View
    :ranking-id="String(route.params.rankingId || '')"
    :entry-id="String(route.params.entryId || '')"
  />
</template>
