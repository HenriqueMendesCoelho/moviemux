<script setup lang="ts">
import {
  computed,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  useId,
  watch,
} from 'vue';
import { useI18n } from 'vue-i18n';
import BaseIcon from '~/core/components/BaseIcon.vue';

const props = defineProps<{ href: string; canAdd: boolean; canManage: boolean }>();
const emit = defineEmits<{ add: [] }>();
const { t } = useI18n();
const panelId = useId();
const root = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>();
const scrolled = ref(false),
  blocked = ref(false),
  open = ref(false);
let listening = false;
let observer: MutationObserver | undefined;
const visible = computed(() => scrolled.value && !blocked.value);
function updateVisibility() {
  scrolled.value = window.scrollY > Math.min(640, Math.max(250, window.innerHeight * 0.65));
  const mobile = window.matchMedia('(max-width: 760px)').matches;
  const focused = document.activeElement;
  const editing =
    focused instanceof HTMLElement &&
    focused.matches(
      'input:not([type=checkbox]):not([type=radio]):not([type=button]), textarea, [contenteditable=true]',
    );
  const constrained =
    window.visualViewport && window.innerHeight - window.visualViewport.height > 120;
  blocked.value =
    !!document.querySelector('dialog[open], .mm-sidebar.is-open') ||
    (mobile && (editing || !!constrained));
}
function close(restoreFocus = false) {
  open.value = false;
  if (restoreFocus) trigger.value?.focus({ preventScroll: true });
}
function outside(event: PointerEvent) {
  if (open.value && event.target instanceof Node && !root.value?.contains(event.target)) close();
}
function escape(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    event.stopPropagation();
    close(true);
  }
}
function focusChanged() {
  void nextTick(updateVisibility);
}
function start() {
  if (listening) return;
  listening = true;
  updateVisibility();
  window.addEventListener('scroll', updateVisibility, { passive: true });
  window.addEventListener('resize', updateVisibility);
  window.visualViewport?.addEventListener('resize', updateVisibility);
  document.addEventListener('focusin', focusChanged);
  document.addEventListener('focusout', focusChanged);
  document.addEventListener('pointerdown', outside);
  document.addEventListener('keydown', escape);
  observer = new MutationObserver(updateVisibility);
  const sidebar = document.querySelector('.mm-sidebar');
  if (sidebar) observer.observe(sidebar, { attributes: true, attributeFilter: ['class'] });
  observer.observe(document.body, {
    subtree: true,
    attributes: true,
    attributeFilter: ['open'],
    childList: true,
  });
}
function stop() {
  if (!listening) return;
  listening = false;
  observer?.disconnect();
  window.removeEventListener('scroll', updateVisibility);
  window.removeEventListener('resize', updateVisibility);
  window.visualViewport?.removeEventListener('resize', updateVisibility);
  document.removeEventListener('focusin', focusChanged);
  document.removeEventListener('focusout', focusChanged);
  document.removeEventListener('pointerdown', outside);
  document.removeEventListener('keydown', escape);
  close();
}
function toTop() {
  close();
  document.querySelector<HTMLElement>('.mm-collection-heading h1')?.focus({ preventScroll: true });
  window.scrollTo({
    top: 0,
    left: 0,
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
  });
}
watch(visible, (value) => {
  if (!value) close();
});
watch([() => props.href, () => props.canAdd, () => props.canManage], () => close());
onMounted(start);
onActivated(start);
onDeactivated(stop);
onBeforeUnmount(stop);
</script>

<template>
  <aside
    v-if="visible"
    ref="root"
    class="mm-collection-fab tw:fixed tw:z-20 tw:flex tw:w-max tw:flex-col-reverse tw:items-end tw:gap-2.5"
    :aria-label="t('components.quickActions')"
  >
    <button
      ref="trigger"
      type="button"
      class="mm-fab-trigger tw:relative tw:isolate tw:grid tw:size-14 tw:cursor-pointer tw:place-items-center tw:text-mm-link tw:shadow-mm-float"
      :aria-label="t('components.quickActions')"
      :aria-expanded="open"
      :aria-controls="panelId"
      @click="open = !open"
    >
      <BaseIcon :name="open ? 'close' : 'quick-actions'" />
    </button>
    <div
      v-show="open"
      :id="panelId"
      class="mm-fab-panel tw:relative tw:isolate tw:w-max tw:max-w-full tw:overflow-hidden tw:rounded-mm-panel tw:shadow-mm-float"
    >
      <div class="mm-fab-panel-scroll tw:grid tw:gap-[3px] tw:overflow-y-auto tw:p-1.5">
        <button type="button" class="mm-fab-action" @click="toTop">
          <BaseIcon name="chevron-up" /><span>{{ t('components.backTop') }}</span>
        </button>
        <button
          v-if="canAdd"
          class="mm-fab-action mm-fab-add"
          type="button"
          @click="
            close(true);
            emit('add');
          "
        >
          <BaseIcon name="plus" /><span>{{ t('catalog.addMovie') }}</span>
        </button>
        <NuxtLink v-if="canManage" class="mm-fab-action" :to="href + '/settings'" @click="close()"
          ><BaseIcon name="settings" /><span>{{
            t('components.collectionSettings')
          }}</span></NuxtLink
        >
      </div>
    </div>
  </aside>
</template>

<style scoped>
.mm-collection-fab {
  inset-inline-end: max(20px, env(safe-area-inset-right));
  bottom: max(20px, calc(env(safe-area-inset-bottom) + 12px));
  max-width: calc(100vw - 40px);
}
.mm-fab-trigger {
  border: 1px solid var(--mm-tint-border);
  border-radius: 19px;
  background: transparent;
  transition:
    transform 150ms ease,
    border-color 150ms ease;
}
.mm-fab-trigger::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  border-radius: inherit;
  background: linear-gradient(135deg, var(--mm-tint), transparent), var(--mm-overlay-bg);
}
@supports ((backdrop-filter: blur(12px)) or (-webkit-backdrop-filter: blur(12px))) {
  .mm-fab-trigger::before {
    background: linear-gradient(135deg, var(--mm-tint), transparent), var(--mm-glass-raised);
    -webkit-backdrop-filter: blur(14px) saturate(150%);
    backdrop-filter: blur(14px) saturate(150%);
  }
}
.mm-fab-trigger:hover {
  transform: translateY(-2px);
  border-color: var(--mm-link);
}
.mm-fab-trigger svg {
  width: 25px;
  height: 25px;
}
.mm-fab-panel {
  border: 1px solid var(--mm-border);
  background: transparent;
}
.mm-fab-panel::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  border-radius: inherit;
  background: linear-gradient(145deg, var(--mm-tint), transparent 68%), var(--mm-overlay-bg);
}
@supports ((backdrop-filter: blur(12px)) or (-webkit-backdrop-filter: blur(12px))) {
  .mm-fab-panel::before {
    background: linear-gradient(145deg, var(--mm-tint), transparent 68%), var(--mm-glass-raised);
    -webkit-backdrop-filter: blur(24px) saturate(145%);
    backdrop-filter: blur(24px) saturate(145%);
  }
}
.mm-fab-panel-scroll {
  max-height: calc(100vh - 104px - env(safe-area-inset-bottom));
  max-height: calc(100dvh - 104px - env(safe-area-inset-bottom));
}
.mm-fab-action {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  min-height: 44px;
  padding: 10px 13px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: var(--mm-text);
  text-align: start;
  text-decoration: none;
  font-size: 0.88rem;
  font-weight: 650;
  cursor: pointer;
}
.mm-fab-action:hover,
.mm-fab-add {
  background: var(--mm-tint);
}
.mm-fab-add svg,
.mm-fab-action:hover svg {
  color: var(--mm-link);
}
@media (forced-colors: active) {
  .mm-fab-panel::before {
    background: Canvas;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}
.mm-fab-trigger:focus-visible,
.mm-fab-action:focus-visible {
  outline: var(--mm-focus-width) solid var(--mm-focus-ring);
  outline-offset: var(--mm-focus-offset);
}
@media (max-width: 760px) {
  .mm-collection-fab {
    inset-inline-end: max(14px, env(safe-area-inset-right));
    bottom: max(14px, calc(env(safe-area-inset-bottom) + 8px));
  }
  .mm-fab-trigger {
    width: 52px;
    height: 52px;
    border-radius: 17px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .mm-fab-trigger {
    transition: none;
  }
  .mm-fab-trigger:hover {
    transform: none;
  }
}
</style>
