<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t, locale } = useI18n();
useHead(() => ({
  htmlAttrs: { lang: locale.value === 'en' ? 'en' : 'pt-BR' },
  meta: [{ name: 'description', content: t('shell.description') }],
}));
import { computed } from 'vue';
import { isNeutralCollectionRoute } from './core/neutral-collection-route';
import { useUserStore } from './core/stores/UserStore';
import AppFeedback from './core/layout/AppFeedback.vue';
import XpEventNotice from './modules/progression/components/XpEventNotice.vue';
import AccountBadgeCelebration from './modules/progression/components/AccountBadgeCelebration.vue';
import { useStyleStore } from './core/stores/StyleStore';
const style = useStyleStore();
const user = useUserStore();
const route = useRoute();
const neutral = computed(() => isNeutralCollectionRoute(route));
const savedTheme = useCookie<string | null>('theme');
if (savedTheme.value) style.layoutSettings.darkMode = savedTheme.value === 'dark';
useHead(() => ({ htmlAttrs: { 'data-theme': style.layoutSettings.darkMode ? 'dark' : 'light' } }));
onMounted(() => style.initializeTheme());
</script>
<template>
  <NuxtLayout
    ><NuxtPage
      :key="neutral ? 'anonymous-collection' : user.user.generation || 'anonymous'"
      :keepalive="{ include: ['MovieMuxHomePage', 'MovieMuxCollectionHomePage'], max: 6 }"
  /></NuxtLayout>
  <AppFeedback v-if="!neutral" />
  <XpEventNotice
    v-if="!neutral && user.user.isLoged && user.user.generation"
    :key="'xp-event-' + user.user.generation"
  />
  <AccountBadgeCelebration
    v-if="!neutral && user.user.isLoged && user.user.generation"
    :key="user.user.generation"
  />
</template>
