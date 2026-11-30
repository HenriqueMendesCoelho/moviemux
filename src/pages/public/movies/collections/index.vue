<script setup lang="ts">
import PublicCollectionDirectoryView from '~/modules/ranking/views/PublicCollectionDirectoryView.vue';
import { useI18n } from 'vue-i18n';
const { t } = useI18n();
definePageMeta({
  name: 'public-collection-directory',
  layout: false,
  roles: ['UNSECURE'],
  publicCollection: true,
});
useHead(() => ({
  title: `MovieMux - ${t('publicCollection.discoverTitle')}`,
  meta: [{ name: 'robots', content: 'noindex, nofollow, noarchive' }],
}));
</script>
<template><PublicCollectionDirectoryView /></template>
