<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref, useId } from 'vue';

const props = defineProps<{ label?: string; description?: string }>();
const trigger = ref<HTMLElement>();
const panel = ref<HTMLElement>();
const open = ref(false);
const ready = ref(false);
const portal = ref<HTMLElement>();
const topLayer = ref(false);
const id = `tooltip-${useId()}`;
const position = ref({ left: '8px', top: '8px' });
let touch = false;
let hovering = false;
let focused = false;
let pinned = false;
let timer: ReturnType<typeof setTimeout> | undefined;

function place() {
  if (!trigger.value || !panel.value || !open.value) return;
  const rect = trigger.value.getBoundingClientRect();
  const viewport = window.visualViewport;
  const x = viewport?.offsetLeft ?? 0;
  const y = viewport?.offsetTop ?? 0;
  const width = viewport?.width ?? window.innerWidth;
  const height = viewport?.height ?? window.innerHeight;
  if (rect.bottom < y || rect.top > y + height || rect.right < x || rect.left > x + width) {
    close();
    return;
  }
  const w = panel.value.offsetWidth;
  const h = panel.value.offsetHeight;
  const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));
  position.value = {
    left: `${clamp(rect.left + (rect.width - w) / 2, x + 8, x + width - w - 8)}px`,
    top: `${clamp(rect.bottom + 6 + h <= y + height - 8 ? rect.bottom + 6 : rect.top - h - 6, y + 8, y + height - h - 8)}px`,
  };
  ready.value = true;
}
function outside(event: PointerEvent) {
  if (
    !trigger.value?.contains(event.target as Node) &&
    !panel.value?.contains(event.target as Node)
  )
    close();
}
function keydown(event: KeyboardEvent) {
  if (event.key !== 'Escape' || !open.value) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  close();
}
function listeners(add: boolean) {
  const method = add ? 'addEventListener' : 'removeEventListener';
  if (add) {
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', keydown, true);
  } else {
    document.removeEventListener('pointerdown', outside, true);
    document.removeEventListener('keydown', keydown, true);
  }
  window[method]('scroll', place, true);
  window[method]('resize', place);
  window.visualViewport?.[method]('scroll', place);
  window.visualViewport?.[method]('resize', place);
}
async function show() {
  clearTimeout(timer);
  if (open.value || !trigger.value) return;
  portal.value = trigger.value.closest('dialog[open]') ?? document.body;
  topLayer.value = 'showPopover' in HTMLElement.prototype;
  open.value = true;
  listeners(true);
  await nextTick();
  if (!open.value || !panel.value) return;
  if (topLayer.value) panel.value.showPopover();
  place();
}
function close() {
  clearTimeout(timer);
  if (open.value) listeners(false);
  if (topLayer.value && panel.value?.matches(':popover-open')) panel.value.hidePopover();
  open.value = false;
  ready.value = false;
  pinned = false;
}
function leave() {
  hovering = false;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (!hovering && !focused && !pinned) close();
  }, 120);
}
function enter(event: PointerEvent) {
  if (event.pointerType === 'touch') return;
  touch = false;
  hovering = true;
  void show();
}
function pointerDown(event: PointerEvent) {
  touch = event.pointerType === 'touch';
}
function focus() {
  focused = true;
  if (!touch) void show();
}
function blur() {
  focused = false;
  close();
}
function activate() {
  if (touch) {
    if (open.value) close();
    else {
      pinned = true;
      void show();
    }
  } else if (!open.value) void show();
}
function keyboardActivate(event: KeyboardEvent) {
  event.preventDefault();
  event.stopPropagation();
  if (open.value) close();
  else void show();
}
onBeforeUnmount(close);
</script>

<template>
  <span
    v-if="props.label && props.description"
    ref="trigger"
    role="img"
    tabindex="0"
    :aria-label="props.label"
    :aria-describedby="open ? id : undefined"
    class="mm-tooltip-trigger"
    @pointerenter="enter"
    @pointerleave="leave"
    @pointerdown.stop="pointerDown"
    @focus="focus"
    @blur="blur"
    @click.stop.prevent="activate"
    @keydown.enter="keyboardActivate"
    @keydown.space="keyboardActivate"
  >
    <slot />
    <Teleport v-if="open && portal" :to="portal">
      <span
        :id="id"
        ref="panel"
        role="tooltip"
        class="mm-tooltip mm-popup-surface mm-popup-strong mm-tooltip-portal"
        :popover="topLayer ? 'manual' : undefined"
        :style="{ ...position, visibility: ready ? 'visible' : 'hidden' }"
        @pointerenter="enter"
        @pointerleave="leave"
        >{{ props.description }}</span
      >
    </Teleport>
  </span>
  <span v-else class="mm-tooltip mm-popup-surface" role="tooltip"><slot /></span>
</template>
<style scoped>
.mm-tooltip {
  display: none;
  position: absolute;
  z-index: 60;
  border: 1px solid var(--mm-border);
  padding: 6px 10px;
  border-radius: 8px;
  font-size: 0.75rem;
  white-space: normal;
  max-width: 260px;
  bottom: 100%;
  left: 0;
}
:hover > .mm-tooltip,
:focus-within > .mm-tooltip {
  display: block;
}
.mm-tooltip-trigger {
  cursor: help;
}
.mm-tooltip-trigger:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 2px;
  border-radius: 4px;
}
.mm-tooltip-portal {
  display: block;
  position: fixed;
  z-index: 10000;
  inset: auto;
  margin: 0;
  width: max-content;
  max-width: min(260px, calc(100vw - 16px));
  max-height: calc(100dvh - 16px);
  overflow: auto;
  overflow-wrap: anywhere;
  box-shadow: 0 10px 30px rgb(0 0 0 / 20%);
  line-height: 1.45;
  pointer-events: auto;
}
</style>
