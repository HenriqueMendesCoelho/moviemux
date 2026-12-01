<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import View from '~/modules/friendships/views/FriendshipsView.vue';
import type { FriendshipView } from '~/modules/friendships/contract';
const { t } = useI18n();
const route = useRoute();
const router = useRouter();
type Tab = FriendshipView | 'CANDIDATES';
const requestedView = computed<Tab>(() => {
  const value = route.query.view;
  return value === 'INCOMING' ||
    value === 'OUTGOING' ||
    value === 'BLOCKED' ||
    value === 'CANDIDATES'
    ? value
    : 'FRIENDS';
});
function changeView(view: Tab) {
  void router.replace({ name: 'friends', query: view === 'FRIENDS' ? {} : { view } });
}
definePageMeta({ name: 'friends', layout: 'default', roles: ['ADM', 'USER'] });
useHead(() => ({ title: `MovieMux - ${t('friendships.title')}` }));
</script>
<template>
  <View :requested-view="requestedView" @view-change="changeView" />
</template>
