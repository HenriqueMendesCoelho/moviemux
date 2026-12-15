<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useNuxtApp } from '#imports';
import AccountAvatar from '~/core/components/AccountAvatar.vue';
import AccountIdentityBadges from '~/modules/progression/components/AccountIdentityBadges.vue';
import { useUserStore } from '~/core/stores/UserStore';
import { miniProfilePath, type MiniProfile, type MiniProfileReference } from '../contract';
import { readProfile } from '../services/MiniProfileService';

const props = defineProps<{
  label: string;
  reference?: MiniProfileReference;
  withinDialog?: boolean;
}>();
const { t, n, locale } = useI18n();
const user = useUserStore();
const nuxt = useNuxtApp();
const panelId = useId();
const trigger = ref<HTMLButtonElement>();
const panel = ref<HTMLElement>();
const open = ref(false);
const busy = ref(false);
const profile = ref<MiniProfile>();
const position = ref({ left: '12px', top: '12px', width: 'min(360px, calc(100vw - 24px))' });
const available = computed(
  () => user.user.isLoged && props.reference && miniProfilePath(props.reference),
);
const memberSince = computed(() => {
  if (!profile.value) return '';
  return new Intl.DateTimeFormat(locale.value, {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(profile.value.memberSince + '-01T00:00:00Z'));
});
let request: AbortController | undefined;

function place() {
  if (!trigger.value || !panel.value || !open.value) return;
  const rect = trigger.value.getBoundingClientRect();
  const width = Math.min(360, window.innerWidth - 24);
  const height = panel.value.offsetHeight;
  const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
  const below = rect.bottom + 8;
  const above = rect.top - height - 8;
  const top =
    below + height <= window.innerHeight - 12 || above < 12
      ? Math.max(12, Math.min(below, window.innerHeight - height - 12))
      : above;
  position.value = { left: left + 'px', top: top + 'px', width: width + 'px' };
}

function close(restore = false) {
  if (!open.value) return;
  request?.abort();
  request = undefined;
  profile.value = undefined;
  busy.value = false;
  open.value = false;
  document.removeEventListener('pointerdown', dismiss, true);
  document.removeEventListener('focusin', dismiss, true);
  document.removeEventListener('keydown', escape, true);
  window.removeEventListener('scroll', place, true);
  window.removeEventListener('resize', place);
  if (restore && trigger.value?.isConnected) trigger.value.focus({ preventScroll: true });
}
function dismiss(event: Event) {
  if (!(event.target instanceof Node)) return;
  if (panel.value?.contains(event.target) || trigger.value?.contains(event.target)) return;
  close();
}
function escape(event: KeyboardEvent) {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  event.stopPropagation();
  close(true);
}
async function toggle() {
  if (open.value) return close(true);
  if (!available.value || !props.reference) return;
  const ref = { ...props.reference };
  const current = new AbortController();
  request = current;
  open.value = true;
  busy.value = true;
  document.addEventListener('pointerdown', dismiss, true);
  document.addEventListener('focusin', dismiss, true);
  document.addEventListener('keydown', escape, true);
  window.addEventListener('scroll', place, true);
  window.addEventListener('resize', place);
  await nextTick();
  if (request !== current) return;
  if (props.withinDialog) panel.value?.showPopover();
  place();
  panel.value?.focus({ preventScroll: true });
  try {
    const data = await nuxt.runWithContext(() => readProfile(ref, current.signal));
    if (request === current) profile.value = data;
  } catch {
    // Empty projection is displayed as unavailable, without disclosing the reason.
  } finally {
    if (request === current) {
      busy.value = false;
      await nextTick();
      place();
    }
  }
}
watch(
  () => [available.value, user.user.id, user.user.generation, props.label],
  () => close(),
  { flush: 'sync' },
);
onBeforeUnmount(() => close());
</script>

<template>
  <button
    v-if="available"
    ref="trigger"
    type="button"
    class="mm-mini-profile-name"
    :aria-expanded="open"
    :aria-controls="open ? panelId : undefined"
    @click="toggle"
  >
    {{ label }}
  </button>
  <span v-else>{{ label }}</span>
  <Teleport v-if="open" to="body" :disabled="withinDialog">
    <section
      :id="panelId"
      ref="panel"
      class="mm-mini-profile mm-popup-surface"
      :popover="withinDialog ? 'manual' : undefined"
      role="region"
      :aria-label="t('components.miniProfileTitle')"
      :aria-busy="busy"
      tabindex="-1"
      :style="position"
    >
      <button
        type="button"
        class="mm-button mm-button-ghost mm-mini-profile-close"
        :aria-label="t('components.closeDialog')"
        @click="close(true)"
      >
        ✕
      </button>
      <p v-if="busy" role="status">{{ t('components.miniProfileLoading') }}</p>
      <p v-else-if="!profile" role="status">{{ t('components.miniProfileUnavailable') }}</p>
      <template v-else>
        <header class="mm-mini-profile-header">
          <AccountAvatar
            :name="profile.displayName"
            :avatar-url="profile.avatarUrl"
            :preview="false"
          />
          <div>
            <h3>{{ profile.displayName }}</h3>
            <p class="mm-muted">{{ t('components.miniProfileSince', { date: memberSince }) }}</p>
          </div>
        </header>
        <div class="mm-mini-profile-level">
          <strong>{{ t('components.miniProfileLevel', { level: n(profile.level) }) }}</strong>
          <AccountIdentityBadges :badge="profile.badge" />
        </div>
        <progress
          :aria-label="t('components.miniProfileProgress')"
          :value="profile.progress"
          max="100"
        />
        <h4>{{ t('components.miniProfilePublicLists') }}</h4>
        <p
          v-if="profile.watchlistFollowerCount !== undefined"
          class="mm-mini-profile-followers mm-muted"
        >
          {{ t('components.miniProfileWatchlistFollowers') }}:
          <strong>{{ n(profile.watchlistFollowerCount) }}</strong>
        </p>
        <ul v-if="profile.lists.length">
          <li v-for="list in profile.lists" :key="list.id">
            <NuxtLink
              :prefetch="false"
              :to="{ name: 'movie-watchlist-id', params: { id: list.id } }"
              @click="close()"
              >{{ list.name }}</NuxtLink
            >
          </li>
        </ul>
        <p v-else class="mm-muted">{{ t('components.miniProfileNoPublicLists') }}</p>
      </template>
    </section>
  </Teleport>
</template>

<style scoped>
.mm-mini-profile-name {
  border: 0;
  padding: 3px 0;
  background: transparent;
  font: inherit;
  color: var(--mm-link);
  text-align: start;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
  overflow-wrap: anywhere;
}
.mm-mini-profile {
  position: fixed;
  inset: auto;
  margin: 0;
  z-index: 110;
  box-sizing: border-box;
  min-height: 64px;
  max-height: min(440px, calc(100dvh - 24px));
  overflow: auto;
  overscroll-behavior: contain;
  padding: 14px 16px;
  border: 1px solid var(--mm-border);
  border-radius: 18px;
  box-shadow: 0 12px 34px rgb(0 0 0 / 24%);
  outline: none;
  color: var(--mm-text);
  text-align: start;
  overflow-wrap: anywhere;
}
.mm-mini-profile-close {
  float: right;
  margin: -4px -6px 4px 8px;
}
.mm-mini-profile-header,
.mm-mini-profile-level {
  display: flex;
  align-items: center;
  gap: 10px;
}
.mm-mini-profile-header :deep(.mm-account-avatar) {
  width: 42px;
  height: 42px;
  flex-shrink: 0;
}
.mm-mini-profile h3,
.mm-mini-profile p,
.mm-mini-profile h4 {
  margin: 0;
}
.mm-mini-profile-header,
.mm-mini-profile h4 {
  margin-bottom: 8px;
}
.mm-mini-profile p.mm-mini-profile-followers {
  margin-bottom: 8px;
}
.mm-mini-profile progress {
  display: block;
  width: 100%;
  margin: 5px 0 12px;
  height: 6px;
  overflow: hidden;
  appearance: none;
  border: 0;
  border-radius: 99px;
  background: var(--mm-tint);
  color: var(--mm-link);
}
.mm-mini-profile progress::-webkit-progress-bar {
  background: var(--mm-tint);
}
.mm-mini-profile progress::-webkit-progress-value {
  border-radius: 99px;
  background: var(--mm-link);
}
.mm-mini-profile progress::-moz-progress-bar {
  border-radius: 99px;
  background: var(--mm-link);
}
.mm-mini-profile ul {
  list-style: none;
  margin: 0;
  padding: 0;
}
.mm-mini-profile li a {
  display: flex;
  align-items: center;
  min-height: 38px;
  color: var(--mm-link);
}
</style>
