<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t } = useI18n();
import LanguageSelector from '~/core/i18n/LanguageSelector.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import SelfIdentityBadges from '~/modules/progression/components/SelfIdentityBadges.vue';
import SelfAvatar from '~/modules/profile/avatar/SelfAvatar.vue';
import { avatarFeatureEnabled } from '~/modules/profile/avatar/contract';
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useUserStore } from '~/core/stores/UserStore';
import { useStyleStore } from '~/core/stores/StyleStore';
import SidebarRouteButtons from './SidebarRouteButtons.vue';
import { signedInMovieLanding } from '~/core/legacy-board-retirement';
import { useLegacyBoardAvailable } from '~/core/useLegacyBoardAvailable';
import logo from '~/assets/logo.webp';
import { showError } from '~/core/utils/NotificationUtils';
const props = withDefaults(defineProps<{ mobile?: boolean }>(), { mobile: false });
const panel = ref<HTMLElement>();
const pwa = useNuxtApp().$pwaInstall;
async function install() {
  await pwa?.install();
  if (pwa?.state.feedback) showError(pwa.state.feedback);
}
const user = useUserStore();
const avatarEnabled = avatarFeatureEnabled(useRuntimeConfig().public.profileAvatarEnabled);
const landing = signedInMovieLanding(useLegacyBoardAvailable());
const style = useStyleStore();
const mobileOpen = computed(() => props.mobile && style.layoutSettings.isSideBarExpanded);
let opener: HTMLElement | null = null;
let focusGeneration = 0;
function close() {
  style.layoutSettings.isSideBarExpanded = false;
}
function focusable() {
  return Array.from(
    panel.value?.querySelectorAll<HTMLElement>(
      'a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex]:not([tabindex="-1"])',
    ) ?? [],
  ).filter(
    (element) =>
      !element.closest('[inert],[hidden]') &&
      getComputedStyle(element).display !== 'none' &&
      getComputedStyle(element).visibility !== 'hidden',
  );
}
watch(mobileOpen, async (open, wasOpen) => {
  const generation = ++focusGeneration;
  if (open) {
    opener = document.activeElement as HTMLElement | null;
    await nextTick();
    if (generation !== focusGeneration) return;
    if (mobileOpen.value && !document.querySelector('dialog[open]'))
      (focusable()[0] ?? panel.value)?.focus();
  } else if (wasOpen) {
    await nextTick();
    if (generation !== focusGeneration) return;
    if (
      !mobileOpen.value &&
      props.mobile &&
      opener?.isConnected &&
      !document.querySelector('dialog[open]')
    )
      opener.focus();
    opener = null;
  }
});
function keydown(event: KeyboardEvent) {
  if (!mobileOpen.value || document.querySelector('dialog[open]')) return;
  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopPropagation();
    close();
    return;
  }
  if (event.key !== 'Tab') return;
  const controls = focusable(),
    first = controls[0],
    last = controls.at(-1);
  if (!first) {
    event.preventDefault();
    panel.value?.focus();
    return;
  }
  const active = document.activeElement;
  if (event.shiftKey && (active === first || active === panel.value)) {
    event.preventDefault();
    last?.focus();
  } else if (!event.shiftKey && (active === last || active === panel.value)) {
    event.preventDefault();
    first.focus();
  }
}
onBeforeUnmount(() => {
  focusGeneration++;
  opener = null;
});
const loggingOut = ref(false);
async function logout() {
  if (loggingOut.value) return;
  loggingOut.value = true;
  try {
    await user.logout();
    close();
    await navigateTo('/');
  } catch {
    showError(() => t('shell.logoutFailed'));
  } finally {
    loggingOut.value = false;
  }
}
</script>
<template>
  <button
    v-if="mobileOpen"
    class="mm-sidebar-backdrop"
    :aria-label="t('shell.menuClose')"
    @click="close"
  />
  <aside
    id="primary-sidebar"
    ref="panel"
    class="mm-sidebar"
    :class="{ 'is-open': style.layoutSettings.isSideBarExpanded }"
    :inert="mobile && !mobileOpen"
    :aria-hidden="mobile && !mobileOpen ? true : undefined"
    :role="mobileOpen ? 'dialog' : undefined"
    :aria-modal="mobileOpen ? true : undefined"
    :aria-label="t('shell.navigation')"
    tabindex="-1"
    @keydown="keydown"
  >
    <button
      v-if="mobile"
      class="mm-sidebar-close mm-button mm-button-ghost"
      type="button"
      :aria-label="t('shell.navClose')"
      @click="close"
    >
      <BaseIcon name="close" /> {{ t('shell.close') }}
    </button>
    <NuxtLink :to="landing" class="mm-brand"
      ><img :src="logo" alt="" class="mm-original-logo" /><span
        >Movie<span class="mm-accent">Mux</span><small>{{ t('shell.brandTagline') }}</small></span
      ></NuxtLink
    >
    <p class="mm-nav-caption">{{ t('shell.library') }}</p>
    <SidebarRouteButtons :show-texts-side-bar="true" />
    <div class="mm-sidebar-bottom">
      <LanguageSelector />
      <button v-if="pwa?.state.available" type="button" class="mm-nav-link" @click="install">
        <BaseIcon name="download" /> {{ t('shell.install') }}
      </button>
      <button class="mm-nav-link" @click="style.darkThemeToggle()">
        <BaseIcon name="theme" />
        {{ style.layoutSettings.darkMode ? t('shell.lightMode') : t('shell.darkMode') }}</button
      ><NuxtLink to="/profile" class="mm-user"
        ><SelfAvatar v-if="avatarEnabled" />
        <span v-else class="mm-avatar">{{ user.user.name?.slice(0, 1) || 'M' }}</span>
        <span class="mm-user-details"
          ><span class="mm-user-name"
            ><span>{{ user.user.name || t('shell.profile') }}</span
            ><SelfIdentityBadges v-if="user.user.isLoged" /></span
          ><small>{{ t('shell.profileTagline') }}</small></span
        ></NuxtLink
      ><button class="mm-text-button" :disabled="loggingOut" @click="logout">
        {{ t('shell.logout') }} <BaseIcon name="arrow" />
      </button>
    </div>
  </aside>
</template>

<style scoped>
.mm-user .mm-avatar {
  flex: 0 0 38px;
}
.mm-user-details {
  min-width: 0;
}
.mm-user-name {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.25rem;
  min-width: 0;
}
.mm-user-name > span {
  min-width: 0;
  overflow-wrap: anywhere;
}

.mm-sidebar {
  overflow-y: auto;
  overscroll-behavior: contain;
}
.mm-sidebar-close {
  align-self: flex-end;
  margin-bottom: 12px;
}
@media (max-width: 760px) {
  .mm-sidebar-bottom > .mm-text-button {
    min-width: 44px;
    min-height: 44px;
  }
  .mm-sidebar {
    visibility: hidden;
  }
  .mm-sidebar.is-open {
    visibility: visible;
  }
}
</style>
