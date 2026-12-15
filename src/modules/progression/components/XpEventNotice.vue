<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useNuxtApp, useRoute } from '#imports';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import { readXpEvent, type XpEvent } from '../utils/xpEventContract';
import { XpEventService } from '../services/XpEventService';
import XpEarningGuide from './XpEarningGuide.vue';

const { t } = useI18n();
const user = useUserStore();
const route = useRoute();
const nuxt = useNuxtApp();
const event = ref<XpEvent>();
let request: AbortController | undefined;
let expires: ReturnType<typeof setTimeout> | undefined;
let lastAttempt = 0;
let mounted = false;
const seen = new Set<string>();

function present(candidate: XpEvent, account: string) {
  const now = Date.now();
  if (
    candidate.canceled_at !== null ||
    Date.parse(candidate.starts_at) > now ||
    Date.parse(candidate.ends_at) <= now ||
    document.visibilityState !== 'visible'
  )
    return;
  const key = 'mm-xp-event-seen:' + account + ':' + candidate.id;
  if (seen.has(key)) return;
  try {
    if (localStorage.getItem(key)) return;
    localStorage.setItem(key, '1');
  } catch {
    // Browsers can deny persistent storage. Still deduplicate during this page lifetime.
  }
  seen.add(key);
  event.value = candidate;
  clearTimeout(expires);
  const closeAfter = () => {
    const remaining = Date.parse(candidate.ends_at) - Date.now();
    if (remaining <= 0) event.value = undefined;
    else expires = setTimeout(closeAfter, Math.min(remaining, 2_147_000_000));
  };
  closeAfter();
}
async function check() {
  if (
    !mounted ||
    !user.user.isLoged ||
    !user.user.id ||
    !user.user.generation ||
    request ||
    document.visibilityState !== 'visible' ||
    Date.now() - lastAttempt < 60_000
  )
    return;
  lastAttempt = Date.now();
  const account = user.user.id;
  const generation = user.user.generation;
  const current = new AbortController();
  request = current;
  try {
    const candidate = readXpEvent(
      await nuxt.runWithContext(() => XpEventService.active(current.signal)),
    );
    if (
      request !== current ||
      !user.user.isLoged ||
      user.user.id !== account ||
      user.user.generation !== generation
    )
      return;
    if (!candidate || candidate.id !== event.value?.id) event.value = undefined;
    if (candidate) present(candidate, account);
  } catch {
    // Does not interrupt entry on older API, bad response or stale session.
  } finally {
    if (request === current) request = undefined;
  }
}

function reset() {
  request?.abort();
  request = undefined;
  clearTimeout(expires);
  event.value = undefined;
  lastAttempt = 0;
}
watch(
  () => [user.user.id, user.user.generation, user.user.isLoged],
  () => {
    reset();
    void check();
  },
  { flush: 'sync' },
);
watch(
  () => route.path,
  () => void check(),
);
onMounted(() => {
  mounted = true;
  document.addEventListener('visibilitychange', check);
  void check();
});
onBeforeUnmount(() => {
  mounted = false;
  document.removeEventListener('visibilitychange', check);
  reset();
});
</script>

<template>
  <aside
    v-if="event"
    class="mm-card mm-glass-panel xp-event-notice"
    :aria-label="t('progression.eventNotice')"
  >
    <button
      type="button"
      class="mm-button mm-button-ghost xp-event-close"
      :aria-label="t('components.closeDialog')"
      @click="event = undefined"
    >
      ×
    </button>
    <p role="status" class="mm-eyebrow xp-event-kicker">{{ t('progression.eventNotice') }}</p>
    <h2>{{ event.title }}</h2>
    <XpEarningGuide extra-earning-available />
  </aside>
</template>

<style scoped>
.xp-event-notice {
  position: fixed;
  z-index: 70;
  right: max(12px, env(safe-area-inset-right));
  top: max(64px, calc(env(safe-area-inset-top) + 52px));
  width: min(382px, calc(100vw - 24px));
  max-height: calc(100dvh - 80px);
  overflow: auto;
  box-sizing: border-box;
  padding: 1rem;
  border: 1px solid var(--mm-tint-border, var(--mm-border));
  border-radius: 1rem;
  animation: xp-notice-enter 220ms ease-out;
}
.xp-event-close {
  float: inline-end;
}
.xp-event-kicker {
  margin: 0;
}
.xp-event-notice h2 {
  margin: 0.3rem 0 0.75rem;
  overflow-wrap: anywhere;
}
.xp-event-notice :deep(details) {
  margin-bottom: 0;
}
@keyframes xp-notice-enter {
  from {
    opacity: 0;
    transform: translateY(-8px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}
@media (prefers-reduced-motion: reduce) {
  .xp-event-notice {
    animation: none;
  }
}
</style>
