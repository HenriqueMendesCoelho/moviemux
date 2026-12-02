<script setup lang="ts">
import { nextTick, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import BaseModal from '~/core/components/BaseModal.vue';
import { useProgressionStore } from '../utils/progressionStore';
import { useUserStore } from '~/core/stores/UserStore';
import type { BadgeProjection } from '../utils/badgeProjection';
import AccountIdentityBadges from './AccountIdentityBadges.vue';

const { t } = useI18n();
const store = useProgressionStore();
const session = useUserStore();
const active = ref<BadgeProjection>();
let mounted = false;
let scheduled = false;
let observer: MutationObserver | undefined;

function schedule() {
  if (scheduled || !mounted) return;
  scheduled = true;
  void nextTick(() => {
    scheduled = false;
    if (!mounted || active.value || store.acknowledging || !session.user.isLoged) return;
    const pending = store.pendingBadge;
    if (
      !pending ||
      document.visibilityState !== 'visible' ||
      document.querySelector('dialog[open], .mm-sidebar.is-open')
    )
      return;
    active.value = { ...pending };
  });
}
function dismiss() {
  const shown = active.value;
  if (!shown) return;
  active.value = undefined;
  void store.dismissBadge(shown);
}
function changed(value: boolean) {
  if (!value) dismiss();
}
watch(
  () => [session.user.generation, session.user.id, session.user.isLoged],
  () => {
    active.value = undefined;
    if (mounted && session.user.isLoged) void store.ensure();
  },
  { flush: 'sync' },
);
watch(
  () => [store.pendingBadge, store.acknowledging, store.data],
  () => {
    const current = store.data;
    const shown = active.value;
    if (shown && current) {
      // Do not keep a medal on screen after an authoritative revocation.
      const level =
        shown.highest_level_badge !== null &&
        current.acknowledged_level_badge !== undefined &&
        current.highest_level_badge !== null &&
        current.highest_level_badge >= shown.highest_level_badge &&
        (current.acknowledged_level_badge ?? 0) < shown.highest_level_badge
          ? shown.highest_level_badge
          : null;
      const legacy =
        shown.legacy_badge && current.legacy_badge && current.acknowledged_legacy_badge === false;
      if (!level && !legacy) active.value = undefined;
      else if (level !== shown.highest_level_badge || legacy !== shown.legacy_badge)
        active.value = { highest_level_badge: level, legacy_badge: legacy };
    }
    schedule();
  },
  { flush: 'post' },
);
onMounted(() => {
  mounted = true;
  observer = new MutationObserver(schedule);
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['open', 'class'],
  });
  document.addEventListener('visibilitychange', schedule);
  void store.ensure();
  schedule();
});
onBeforeUnmount(() => {
  mounted = false;
  observer?.disconnect();
  document.removeEventListener('visibilitychange', schedule);
  active.value = undefined;
});
</script>

<template>
  <BaseModal
    :model-value="Boolean(active)"
    :title="t('progression.celebrationTitle')"
    class="mm-celebration-dialog"
    @update:model-value="changed"
  >
    <div v-if="active" class="mm-celebration-content">
      <div class="mm-celebration-art">
        <AccountIdentityBadges :badge="active" full-artwork />
      </div>
      <p class="mm-eyebrow">{{ t('progression.celebrationEyebrow') }}</p>
      <p class="mm-celebration-caption">{{ t('progression.celebrationDescription') }}</p>
      <ul class="mm-celebration-list">
        <li v-if="active.highest_level_badge !== null">
          {{ t('progression.celebrationLevel', { level: active.highest_level_badge }) }}
        </li>
        <li v-if="active.legacy_badge">{{ t('progression.celebrationLegacy') }}</li>
      </ul>
      <button type="button" class="mm-button mm-button-primary" @click="dismiss">
        {{ t('progression.celebrationContinue') }}
      </button>
    </div>
  </BaseModal>
</template>

<style scoped>
.mm-celebration-content {
  text-align: center;
  display: grid;
  justify-items: center;
  gap: 0.8rem;
  min-width: 0;
  padding: 0.5rem 0 0;
}
.mm-celebration-content > p {
  margin: 0;
}
.mm-celebration-art {
  display: flex;
  justify-content: center;
  align-items: center;
  min-height: 8rem;
  width: 100%;
  border-radius: 24px;
  background: radial-gradient(ellipse, rgb(153 108 255 / 17%), transparent 73%);
}
.mm-celebration-art :deep(.mm-identity-badges) {
  gap: 1rem;
  flex-wrap: wrap;
  justify-content: center;
}
.mm-celebration-art :deep(.mm-identity-badge-art) {
  width: clamp(4rem, 20vw, 6rem);
  height: clamp(4.6rem, 24vw, 7rem);
  animation: mm-celebration-reveal 0.55s cubic-bezier(0.2, 0.7, 0.2, 1) both;
}
.mm-celebration-list {
  margin: 0 0 0.6rem;
  padding: 0;
  list-style: none;
  font-size: 1.05rem;
  font-weight: 700;
  display: grid;
  gap: 0.4rem;
}
.mm-celebration-caption {
  color: var(--mm-muted);
  max-width: 36ch;
  line-height: 1.5;
}
@keyframes mm-celebration-reveal {
  from {
    opacity: 0;
    transform: scale(0.85) translateY(8px);
  }
  to {
    opacity: 1;
    transform: scale(1) translateY(0);
  }
}
@media (prefers-reduced-motion: reduce) {
  .mm-celebration-art :deep(.mm-identity-badge-art) {
    animation: none;
  }
}
</style>
