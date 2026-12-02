<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t } = useI18n();
import BaseIcon from '~/core/components/BaseIcon.vue';
import NotificationBell from '~/modules/notifications/components/NotificationBell.vue';
import { useStyleStore } from '~/core/stores/StyleStore';
import { useUserStore } from '~/core/stores/UserStore';
import { useRecommendationUnread } from '~/modules/recommendations/unread';
const style = useStyleStore();
const user = useUserStore();
const { count } = useRecommendationUnread();
</script>
<template>
  <header class="mm-topbar">
    <button
      class="mm-mobile-menu"
      :aria-label="t('shell.menuOpen')"
      aria-controls="primary-sidebar"
      :aria-expanded="style.layoutSettings.isSideBarExpanded"
      @click="style.layoutSettings.isSideBarExpanded = !style.layoutSettings.isSideBarExpanded"
    >
      <BaseIcon name="menu" /></button
    ><span class="mm-topbar-brand" aria-hidden="true">Movie<span class="mm-accent">Mux</span></span>
    <NuxtLink
      v-if="user.user.isLoged"
      :to="{ name: 'recommendations' }"
      class="mm-mobile-recommendations"
      :aria-label="count ? t('recommendations.unreadLabel', { count }) : t('recommendations.title')"
      :title="t('recommendations.title')"
    >
      <svg
        width="21"
        height="21"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.7"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M3 5h18v13H3z M3 6l9 7 9-7" />
      </svg>
      <span v-if="count" aria-hidden="true">{{ count > 99 ? '99+' : count }}</span>
    </NuxtLink>
    <span class="mm-muted">{{ t('shell.story') }}</span>
    <NotificationBell v-if="user.user.isLoged" />
    <NuxtLink
      :to="{ name: 'movie-discover' }"
      class="mm-text-button"
      :aria-label="t('shell.explore')"
      >{{ t('shell.explore') }} <BaseIcon name="arrow"
    /></NuxtLink>
  </header>
</template>

<style scoped>
.mm-mobile-recommendations {
  display: none;
}
@media (max-width: 760px) {
  .mm-topbar {
    gap: 8px;
    min-width: 0;
  }
  .mm-topbar-brand {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .mm-mobile-menu {
    flex: 0 0 44px;
  }
  .mm-topbar .mm-text-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    flex: 0 0 auto;
    min-width: 44px;
    min-height: 44px;
    padding: 0 4px;
    border: 1px solid var(--mm-border);
    border-radius: var(--mm-control-radius);
    background: var(--mm-control-bg);
    color: var(--mm-link);
    white-space: nowrap;
  }
  .mm-mobile-recommendations {
    display: inline-grid;
    position: relative;
    place-items: center;
    flex: 0 0 auto;
    margin-inline-start: auto;
    width: 44px;
    height: 44px;
    border: 1px solid var(--mm-border);
    border-radius: var(--mm-control-radius);
    background: var(--mm-control-bg);
    color: var(--mm-link);
  }
  .mm-mobile-recommendations > span {
    position: absolute;
    inset: -4px -4px auto auto;
    min-width: 1.2rem;
    padding: 0.08rem 0.24rem;
    border-radius: 999px;
    background: var(--mm-overlay-bg);
    border: 1px solid var(--mm-tint-border);
    font-size: 0.68rem;
    font-weight: 700;
    text-align: center;
  }
}
@media (max-width: 430px) {
  .mm-topbar {
    gap: 5px;
    padding-inline: max(10px, env(safe-area-inset-left, 0px))
      max(10px, env(safe-area-inset-right, 0px));
  }
  .mm-topbar .mm-text-button {
    font-size: 0;
  }
  .mm-topbar .mm-text-button svg {
    width: 20px;
    height: 20px;
  }
}
</style>
