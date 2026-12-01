<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import BaseIcon from './BaseIcon.vue';
const props = defineProps<{ label: string; disabled?: boolean }>();
const open = ref(false);
const root = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>();
const panel = ref<HTMLElement>();
const id = useId();
let generation = 0;
function close(restore = false) {
  if (!open.value) return;
  generation++;
  open.value = false;
  if (restore && trigger.value?.isConnected) trigger.value.focus({ preventScroll: true });
}
async function show(keyboard = false) {
  if (props.disabled) return;
  if (open.value && !keyboard) return;
  const started = ++generation;
  open.value = true;
  await nextTick();
  if (keyboard && open.value && started === generation)
    panel.value
      ?.querySelector<HTMLElement>(
        'button:not(:disabled),a[href],input:not(:disabled),[tabindex="0"]',
      )
      ?.focus();
}
function escape(event: KeyboardEvent) {
  if (!open.value) return;
  event.preventDefault();
  event.stopPropagation();
  close(true);
}
function outside(event: PointerEvent) {
  if (!root.value?.contains(event.target as Node)) close();
}
function focusOutside(event: FocusEvent) {
  if (event.relatedTarget && !root.value?.contains(event.relatedTarget as Node)) close();
}
watch(
  open,
  (value) => {
    if (value) document.addEventListener('pointerdown', outside, true);
    else document.removeEventListener('pointerdown', outside, true);
  },
  { flush: 'sync' },
);
watch(
  () => props.disabled,
  (value) => {
    if (value) close();
  },
);
onBeforeUnmount(() => {
  generation++;
  document.removeEventListener('pointerdown', outside, true);
});
function focusTrigger() {
  if (open.value && trigger.value?.isConnected) trigger.value.focus({ preventScroll: true });
}
defineExpose({ close, focusTrigger });
</script>
<template>
  <div ref="root" class="mm-popup-disclosure" @focusout="focusOutside">
    <button
      ref="trigger"
      :id="id + '-trigger'"
      type="button"
      class="mm-button mm-button-ghost mm-popup-disclosure-trigger"
      :aria-expanded="open"
      :aria-controls="open ? id + '-panel' : undefined"
      :disabled="disabled"
      @click="open ? close(true) : show()"
      @keydown.down.prevent="show(true)"
      @keydown.esc="escape"
    >
      <span>{{ label }}</span
      ><BaseIcon name="chevron-down" />
    </button>
    <section
      v-if="open"
      :id="id + '-panel'"
      ref="panel"
      class="mm-disclosure-popup mm-popup-surface"
      role="region"
      :aria-labelledby="id + '-trigger'"
      @keydown.esc.stop.prevent="close(true)"
    >
      <slot />
    </section>
  </div>
</template>
<style scoped>
.mm-popup-disclosure {
  position: relative;
  min-width: 0;
}
.mm-popup-disclosure-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 44px;
  max-width: 100%;
}
.mm-popup-disclosure-trigger span {
  overflow-wrap: anywhere;
  text-align: start;
}
.mm-popup-disclosure-trigger svg {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}
.mm-popup-disclosure-trigger[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
.mm-disclosure-popup {
  position: absolute;
  z-index: 20;
  inset: calc(100% + 6px) 0 auto auto;
  width: min(290px, calc(100vw - 66px));
  max-height: min(320px, 45dvh);
  overflow: auto;
  overscroll-behavior: contain;
  border: 1px solid var(--mm-border);
  border-radius: 14px;
  padding: 8px;
  box-shadow: var(--mm-shadow-float);
}
@media (max-width: 650px) {
  .mm-disclosure-popup {
    inset: calc(100% + 6px) auto auto 0;
  }
}
</style>
