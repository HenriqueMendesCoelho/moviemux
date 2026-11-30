<template>
  <div class="mm-person-portrait">
    <img
      v-if="src && !failed"
      :src="src"
      :alt="name"
      loading="lazy"
      width="185"
      height="278"
      @error="failed = true"
    />
    <div
      v-else
      class="mm-person-silhouette"
      role="img"
      :aria-label="t('components.portraitUnavailable', { name })"
    >
      <span class="mm-person-portrait-icon">
        <svg aria-hidden="true" focusable="false" viewBox="0 0 48 48" fill="none">
          <circle cx="24" cy="16" r="8" stroke="currentColor" stroke-width="2" />
          <path
            d="M9 39v-3a12 12 0 0 1 12-12h6a12 12 0 0 1 12 12v3"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
          />
        </svg>
      </span>
    </div>
  </div>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n';
const { t } = useI18n();
import { ref, watch } from 'vue';
const props = defineProps<{ src?: string; name: string }>();
const failed = ref(false);
watch(
  () => props.src,
  () => {
    failed.value = false;
  },
);
</script>
<style scoped>
.mm-person-portrait {
  width: 100%;
  aspect-ratio: 2/3;
  border-radius: 12px;
  overflow: hidden;
  background: var(--mm-raised);
}
.mm-person-portrait img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.mm-person-silhouette {
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  background:
    radial-gradient(
      ellipse at 20% 12%,
      color-mix(in srgb, var(--mm-link) 18%, transparent),
      transparent 72%
    ),
    linear-gradient(145deg, var(--mm-raised), var(--mm-surface));
  color: var(--mm-link);
  border: 1px solid var(--mm-border);
  border-radius: inherit;
  box-sizing: border-box;
}
.mm-person-portrait-icon {
  display: grid;
  place-items: center;
  width: 54%;
  max-width: 84px;
  aspect-ratio: 1;
  border: 1px solid color-mix(in srgb, var(--mm-link) 35%, var(--mm-border));
  border-radius: 50%;
  background: color-mix(in srgb, var(--mm-link) 12%, var(--mm-surface));
  box-shadow: 0 6px 22px color-mix(in srgb, var(--mm-link) 10%, transparent);
}
.mm-person-portrait-icon svg {
  width: 55%;
  height: 55%;
}
@media (forced-colors: active) {
  .mm-person-silhouette,
  .mm-person-portrait-icon {
    background: Canvas;
    border-color: CanvasText;
    color: CanvasText;
  }
}
</style>
