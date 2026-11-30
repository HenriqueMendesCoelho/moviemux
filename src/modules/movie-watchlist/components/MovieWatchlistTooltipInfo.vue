<template>
  <details ref="disclosure" class="mm-list-info" @toggle="syncListeners">
    <summary ref="trigger">{{ t('library.aboutList') }}</summary>
    <dl
      ref="panel"
      class="mm-popup-surface"
      :class="{ 'mm-list-info-above': above }"
      :style="{ left: left + 'px' }"
    >
      <dt>{{ t('library.createdBy') }}</dt>
      <dd>
        {{ watchlist.user.name }}
        <SelfIdentityBadges v-if="session.user.isLoged && watchlist.user.id === session.user.id" />
      </dd>
      <dt>{{ t('library.movies') }}</dt>
      <dd>{{ watchlist.movies_wishlists?.length || 0 }}/100</dd>
      <dt>{{ t('library.creation') }}</dt>
      <dd>{{ DateUtils.toLocaleString(watchlist.created_at, locale) }}</dd>
      <dt>{{ t('library.update') }}</dt>
      <dd>{{ DateUtils.toLocaleString(watchlist.updated_at, locale) }}</dd>
    </dl>
  </details>
</template>

<script setup lang="ts">
import SelfIdentityBadges from '~/modules/progression/components/SelfIdentityBadges.vue';
import { useUserStore } from '~/core/stores/UserStore';
import { useI18n } from 'vue-i18n';
const { t, locale } = useI18n();
const session = useUserStore();
import { onBeforeUnmount, ref } from 'vue';
import type { WatchlistType } from 'src/core/types/movie-watchlist/WatchlistType';

import DateUtils from 'src/core/utils/DateUtils';

interface Props {
  watchlist: WatchlistType;
}
defineProps<Props>();
const disclosure = ref<HTMLDetailsElement>();
const trigger = ref<HTMLElement>();
const panel = ref<HTMLElement>();
const left = ref(0);
const above = ref(false);
function place() {
  if (!disclosure.value?.open || !panel.value) return;
  const rect = disclosure.value.getBoundingClientRect();
  const viewport = window.visualViewport;
  const originX = viewport?.offsetLeft ?? 0;
  const originY = viewport?.offsetTop ?? 0;
  const width = viewport?.width ?? window.innerWidth;
  const height = viewport?.height ?? window.innerHeight;
  const panelWidth = panel.value.offsetWidth;
  left.value =
    Math.max(originX + 12, Math.min(rect.left, originX + width - panelWidth - 12)) - rect.left;
  const below = originY + height - rect.bottom - 12;
  const before = rect.top - originY - 12;
  above.value = below < panel.value.offsetHeight + 8 && before > below;
}
let listening = false;

function removeListeners() {
  document.removeEventListener('pointerdown', onOutsidePointer, true);
  document.removeEventListener('keydown', onEscape);
  document.removeEventListener('focusin', onFocusChange);
  window.removeEventListener('resize', place);
  window.removeEventListener('scroll', place, true);
  window.visualViewport?.removeEventListener('resize', place);
  window.visualViewport?.removeEventListener('scroll', place);
  listening = false;
}
function syncListeners() {
  if (!disclosure.value?.open) {
    removeListeners();
    return;
  }
  place();
  if (listening) return;
  document.addEventListener('pointerdown', onOutsidePointer, true);
  document.addEventListener('keydown', onEscape);
  document.addEventListener('focusin', onFocusChange);
  window.addEventListener('resize', place);
  window.addEventListener('scroll', place, true);
  window.visualViewport?.addEventListener('resize', place);
  window.visualViewport?.addEventListener('scroll', place);
  listening = true;
}
function dismiss(restoreFocus = false) {
  if (!disclosure.value?.open) return;
  disclosure.value.open = false;
  removeListeners();
  if (restoreFocus) trigger.value?.focus({ preventScroll: true });
}
function isInside(target: EventTarget | null) {
  return target instanceof Node && !!disclosure.value?.contains(target);
}
function onOutsidePointer(event: PointerEvent) {
  if (!isInside(event.target)) dismiss();
}
function onFocusChange(event: FocusEvent) {
  if (!isInside(event.target)) dismiss();
}
function onEscape(event: KeyboardEvent) {
  if (event.key !== 'Escape' || event.defaultPrevented) return;
  const restoreFocus = isInside(document.activeElement);
  if (restoreFocus) event.preventDefault();
  dismiss(restoreFocus);
}
onBeforeUnmount(removeListeners);
</script>

<style scoped>
.mm-list-info {
  font-size: 0.85rem;
  position: relative;
  max-width: 360px;
}
.mm-list-info summary {
  cursor: pointer;
  color: var(--mm-text);
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 8px 12px;
  border: 1px solid var(--mm-border);
  border-radius: var(--mm-control-radius);
  list-style: none;
  background: var(--mm-control-bg);
}
.mm-list-info summary::-webkit-details-marker {
  display: none;
}
.mm-list-info summary::after {
  content: '⌄';
  color: var(--mm-muted);
}
.mm-list-info[open] summary::after {
  transform: rotate(180deg);
}
dl {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  margin: 0;
  position: absolute;
  top: calc(100% + 8px);
  width: min(300px, calc(100vw - 24px));
  max-height: min(320px, calc(100dvh - 24px));
  overflow: auto;
  box-sizing: border-box;
  left: 0;
  z-index: 15;
  border: 1px solid var(--mm-border);
  box-shadow: 0 12px 24px #0002;
  padding: 16px;
  border-radius: 12px;
}
dl.mm-list-info-above {
  top: auto;
  bottom: calc(100% + 8px);
}
dt {
  color: var(--mm-muted);
}
dd {
  margin: 0;
}
</style>
