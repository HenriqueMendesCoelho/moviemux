<template>
  <BaseContainerMain
    ><header class="mm-page-heading">
      <p class="mm-eyebrow">{{ t('account.yourSpace') }}</p>
      <h1>{{ t('account.myProfile') }}</h1>
      <SelfIdentityBadges class="mm-profile-identity" show-name />
      <p class="mm-muted">{{ t('account.profileSubtitle') }}</p>
    </header>
    <nav class="mm-tabs mm-account-tabs" :aria-label="t('account.profileSettings')">
      <button
        class="mm-btn"
        :class="{ 'mm-btn-primary': tab === 'progression' }"
        :aria-pressed="tab === 'progression'"
        @click="tab = 'progression'"
      >
        {{ t('progression.title') }}
      </button>
      <button
        class="mm-btn"
        :class="{ 'mm-btn-primary': tab === 'myData' }"
        :aria-pressed="tab === 'myData'"
        @click="tab = 'myData'"
      >
        {{ t('account.myDetails') }}</button
      ><button
        class="mm-btn"
        :class="{ 'mm-btn-primary': tab === 'security' }"
        :aria-pressed="tab === 'security'"
        @click="tab = 'security'"
      >
        {{ t('account.security') }}
      </button>
    </nav>
    <div v-if="tab === 'progression'" ref="panel" tabindex="-1"><ProfileProgression /></div>
    <section v-else ref="panel" tabindex="-1" class="mm-card mm-profile-panel mm-glass-panel">
      <template v-if="tab === 'myData'">
        <ProfileAvatarPanel v-if="avatarEnabled" />
        <PanelProfile />
        <OwnFriendshipUsername class="mm-profile-username" />
        <RankingInvitationAddress class="mm-profile-invitation-address" />
      </template>
      <PanelSecurityProfile v-else />
    </section>
  </BaseContainerMain>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t } = useI18n();
import { ref, watch, nextTick } from 'vue';
import BaseContainerMain from 'src/core/components/BaseContainerMain.vue';
import RankingInvitationAddress from '~/modules/ranking/components/RankingInvitationAddress.vue';
import OwnFriendshipUsername from '~/modules/friendships/components/OwnFriendshipUsername.vue';
import ProfileProgression from '~/modules/progression/components/ProfileProgression.vue';
import SelfIdentityBadges from '~/modules/progression/components/SelfIdentityBadges.vue';
import PanelProfile from '../components/PanelProfile.vue';
import ProfileAvatarPanel from '../avatar/ProfileAvatarPanel.vue';
import { avatarFeatureEnabled } from '../avatar/contract';
const avatarEnabled = avatarFeatureEnabled(useRuntimeConfig().public.profileAvatarEnabled);
import PanelSecurityProfile from '../components/PanelSecurityProfile.vue';
const tab = ref('progression');
const panel = ref<HTMLElement>();
watch(tab, async () => {
  await nextTick();
  const heading = panel.value?.querySelector<HTMLElement>('h2');
  if (heading) {
    heading.tabIndex = -1;
    heading.focus();
  } else panel.value?.focus();
});
</script>
<style scoped>
.mm-profile-identity {
  font-weight: 650;
  margin-block: 0.15rem 0.4rem;
}

.mm-tabs {
  display: inline-flex;
  gap: 0.5rem;
  margin-top: 1.5rem;
  width: fit-content;
  max-width: 100%;
  padding: 0.35rem;
  border: 1px solid var(--mm-border);
  border-radius: var(--mm-control-radius, 12px);
  background: var(--mm-glass, var(--mm-surface));
  flex-wrap: wrap;
}
.mm-account-tabs .mm-btn {
  border: 1px solid transparent;
  background: transparent;
  color: var(--mm-muted);
  min-width: 0;
  flex: 0 0 auto;
  white-space: nowrap;
}
.mm-account-tabs .mm-btn[aria-pressed='true'] {
  border-color: var(--mm-tint-border, var(--mm-border));
  background: var(--mm-tint, var(--mm-raised));
  color: var(--mm-link);
}
@media (max-width: 500px) {
  .mm-account-tabs {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    width: 100%;
    gap: 0.2rem;
  }
  .mm-account-tabs .mm-btn {
    font-size: 0.78rem;
    min-height: 44px;
    padding: 0.5rem 0.25rem;
  }
}
.mm-profile-panel {
  margin-top: 1.5rem;
  padding: clamp(1rem, 2.5vw, 2rem);
  border-radius: var(--mm-radius, 18px);
  box-shadow: var(--mm-shadow-panel, none);
  min-width: 0;
}
.mm-profile-username {
  margin-top: 1.5rem;
}
.mm-profile-invitation-address {
  margin-top: 2rem;
  padding-top: 1.5rem;
  border-top: 1px solid var(--mm-border);
}
.mm-profile-panel :deep(.mm-form > h2) {
  font-size: clamp(1.25rem, 2vw, 1.6rem);
  letter-spacing: -0.025em;
  margin: 0;
}
.mm-profile-panel :deep(.mm-user-stats) {
  gap: 0.75rem;
}
.mm-profile-panel :deep(.mm-user-stats > div) {
  padding: 1rem;
  background: var(--mm-tint, var(--mm-raised));
  border: 1px solid var(--mm-border);
  border-radius: var(--mm-control-radius, 12px);
}
.mm-profile-panel :deep(.mm-user-stats dd) {
  font-weight: 650;
  font-variant-numeric: tabular-nums;
}
.mm-profile-panel :deep(.mm-checkbox) {
  width: fit-content;
  padding: 0.4rem 0.7rem;
  border-radius: var(--mm-control-radius, 12px);
  background: var(--mm-tint, var(--mm-raised));
}
</style>
