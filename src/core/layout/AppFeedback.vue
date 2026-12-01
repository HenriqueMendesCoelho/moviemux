<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
const { t, te } = useI18n();
import type { Notification, NotificationText } from '../utils/NotificationUtils';
const pwa = useNuxtApp().$pwa;
function notificationText(value: NotificationText) {
  if (typeof value === 'function') return value();
  return te(value) ? t(value) : value;
}
const notices = ref<(Notification & { id: number })[]>([]);
const loading = ref({ active: false, message: '' });
const dialogHost = shallowRef<HTMLDialogElement>();
const noticePanel = ref<HTMLElement>();
const supportsPopover = ref(false);
let observer: MutationObserver | undefined;
let dialogStack: HTMLDialogElement[] = [];
function syncDialogs(records: MutationRecord[] = []) {
  if (
    records.length &&
    !records.some((record) => {
      if (record.target instanceof HTMLDialogElement) return true;
      return [...record.addedNodes, ...record.removedNodes].some(
        (node) =>
          node instanceof HTMLElement && (node.matches('dialog') || node.querySelector('dialog')),
      );
    })
  )
    return;
  for (const record of records) {
    const dialog = record.target;
    if (!(dialog instanceof HTMLDialogElement) || record.type !== 'attributes') continue;
    dialogStack = dialogStack.filter((item) => item !== dialog);
    if (dialog.open && dialog.isConnected) dialogStack.push(dialog);
  }
  dialogStack = dialogStack.filter((dialog) => dialog.open && dialog.isConnected);
  for (const dialog of document.querySelectorAll<HTMLDialogElement>('dialog[open]')) {
    if (!dialogStack.includes(dialog)) dialogStack.push(dialog);
  }
  dialogHost.value = dialogStack.at(-1);
}
async function syncPopover() {
  await nextTick();
  const el = noticePanel.value;
  if (!el?.isConnected || !supportsPopover.value || !dialogHost.value?.open) return;
  try {
    if (notices.value.length || pwa?.needRefresh) {
      if (!el.matches(':popover-open')) el.showPopover();
    } else if (el.matches(':popover-open')) el.hidePopover();
  } catch {
    // Older browsers or a closing native dialog can reject top-layer promotion.
    supportsPopover.value = false;
  }
}
watch([dialogHost, () => notices.value.length, () => pwa?.needRefresh], () => void syncPopover(), {
  flush: 'post',
});
let next = 0;
const timers = new Set<ReturnType<typeof setTimeout>>();
function remove(id: number) {
  notices.value = notices.value.filter((n) => n.id !== id);
}
function onNotice(event: Event) {
  const notice = { ...(event as CustomEvent<Notification>).detail, id: ++next };
  notices.value.push(notice);
  const timer = setTimeout(() => {
    remove(notice.id);
    timers.delete(timer);
  }, notice.timeout);
  timers.add(timer);
}
function onLoading(event: Event) {
  loading.value = (event as CustomEvent).detail;
}
onMounted(() => {
  supportsPopover.value = 'showPopover' in HTMLElement.prototype;
  syncDialogs();
  observer = new MutationObserver(syncDialogs);
  observer.observe(document.body, {
    subtree: true,
    attributes: true,
    attributeFilter: ['open'],
    childList: true,
  });
  window.addEventListener('moviemux:notification', onNotice);
  window.addEventListener('moviemux:loading', onLoading);
});
onBeforeUnmount(() => {
  observer?.disconnect();
  window.removeEventListener('moviemux:notification', onNotice);
  window.removeEventListener('moviemux:loading', onLoading);
  timers.forEach(clearTimeout);
});
</script>
<template>
  <div v-if="loading.active" class="mm-loading mm-popup-surface" role="status">
    <span class="mm-spinner" />{{
      loading.message
        ? te(loading.message)
          ? t(loading.message)
          : loading.message
        : t('components.loading')
    }}
  </div>
  <Teleport :to="dialogHost ?? 'body'" :disabled="!dialogHost">
    <div
      ref="noticePanel"
      class="mm-notifications mm-active-notifications"
      :class="{ 'mm-dialog-notifications': dialogHost }"
      :popover="dialogHost && supportsPopover ? 'manual' : undefined"
      aria-live="polite"
      aria-atomic="false"
    >
      <article v-if="pwa?.needRefresh" class="mm-notice mm-popup-surface">
        <span>{{ t('components.newVersion') }}</span>
        <button @click="pwa.updateServiceWorker()">{{ t('components.update') }}</button>
        <button @click="pwa.cancelPrompt()" :aria-label="t('components.updateLater')">×</button>
      </article>
      <article v-for="n in notices" :key="n.id" :class="['mm-notice', 'mm-popup-surface', n.kind]">
        <span>{{ notificationText(n.message) }}</span
        ><button
          v-if="n.action"
          @click="
            n.action.handler();
            remove(n.id);
          "
        >
          {{ notificationText(n.action.label) }}</button
        ><button :aria-label="t('components.closeNotification')" @click="remove(n.id)">×</button>
      </article>
    </div>
  </Teleport>
</template>

<style scoped>
.mm-active-notifications {
  pointer-events: none;
  padding: 0;
  border: 0;
  margin: 0;
  background: transparent;
  color: var(--mm-text);
  overflow: visible;
  max-width: min(440px, calc(100vw - 32px));
  width: max-content;
}
.mm-active-notifications .mm-notice {
  pointer-events: auto;
}
.mm-dialog-notifications {
  position: absolute;
  inset: auto 12px 12px auto;
  max-width: calc(100% - 24px);
}
.mm-dialog-notifications[popover] {
  position: fixed;
  inset: auto max(16px, env(safe-area-inset-right)) max(16px, env(safe-area-inset-bottom)) auto;
  max-width: min(440px, calc(100vw - 32px));
}
</style>
