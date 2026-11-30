<script setup lang="ts">
import { onMounted, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import PublicCollectionView from '~/modules/ranking/views/PublicCollectionView.vue';
import { canonicalShareToken } from '~/modules/ranking/services/RankingJoinService';
const { t } = useI18n();
definePageMeta({
  name: 'shared-collection',
  layout: false,
  roles: ['UNSECURE'],
  publicCollection: true,
});
useHead(() => ({
  title: `MovieMux - ${t('publicCollection.title')}`,
  meta: [
    { name: 'robots', content: 'noindex, nofollow, noarchive' },
    { name: 'referrer', content: 'no-referrer' },
  ],
}));
const token = ref<string | null>(null);
function readFragment() {
  token.value = canonicalShareToken(window.location.hash.slice(1));
}
onMounted(() => {
  readFragment();
  window.addEventListener('hashchange', readFragment);
});
onBeforeUnmount(() => {
  window.removeEventListener('hashchange', readFragment);
  token.value = null;
});
</script>
<template><PublicCollectionView :share-token="token" shared /></template>
