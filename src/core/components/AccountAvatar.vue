<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import BaseModal from './BaseModal.vue';
import { useUserStore } from '~/core/stores/UserStore';
import { avatarFeatureEnabled, avatarSource } from '~/modules/profile/avatar/contract';
const props = withDefaults(
  defineProps<{ name?: string | null; avatarUrl?: string | null; preview?: boolean }>(),
  { preview: true },
);
const { t } = useI18n();
const user = useUserStore();
const enabled = avatarFeatureEnabled(useRuntimeConfig().public.profileAvatarEnabled);
const failed = ref(false);
const loaded = ref(false);
const thumbnail = ref<HTMLImageElement>();
const previewTrigger = ref<HTMLButtonElement>();
const previewOpen = ref(false);
const previewFailed = ref(false);
const source = computed(() =>
  enabled && user.user.isLoged ? avatarSource(props.avatarUrl) : undefined,
);
watch(
  () => [source.value, user.user.generation, user.user.id, props.name, props.preview],
  () => {
    failed.value = false;
    loaded.value = false;
    previewOpen.value = false;
    previewFailed.value = false;
  },
  { flush: 'sync' },
);
const canPreview = computed(
  () =>
    props.preview && Boolean(source.value && props.name?.trim()) && loaded.value && !failed.value,
);
function openPreview(event: MouseEvent) {
  if (!canPreview.value) return;
  event.stopPropagation();
  previewTrigger.value?.focus({ preventScroll: true });
  previewFailed.value = false;
  previewOpen.value = true;
}
async function changePreview(value: boolean) {
  if (value || !previewOpen.value) return;
  previewOpen.value = false;
  await nextTick();
  if (canPreview.value && previewTrigger.value?.isConnected)
    previewTrigger.value.focus({ preventScroll: true });
}
function failedThumbnail() {
  failed.value = true;
  loaded.value = false;
  previewOpen.value = false;
}
onMounted(() => {
  if (thumbnail.value?.complete && thumbnail.value.naturalWidth > 0) loaded.value = true;
});
const initials = computed(
  () =>
    (props.name ?? '')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((v) => Array.from(v)[0] ?? '')
      .join('')
      .toUpperCase() || 'M',
);
</script>
<template>
  <span
    class="mm-avatar mm-account-avatar"
    :class="{ 'mm-avatar-enabled': enabled }"
    :aria-hidden="canPreview ? undefined : 'true'"
  >
    <img
      v-if="source && !failed"
      ref="thumbnail"
      :src="source"
      alt=""
      loading="lazy"
      referrerpolicy="no-referrer"
      @load="loaded = true"
      @error="failedThumbnail"
    />
    <span v-else>{{ initials }}</span>
    <button
      v-if="canPreview"
      ref="previewTrigger"
      type="button"
      class="mm-avatar-preview-trigger"
      :aria-label="t('profileAvatar.expandPhoto', { name: name?.trim() })"
      aria-haspopup="dialog"
      @click="openPreview"
    />
    <Teleport v-if="previewOpen && canPreview" to="body">
      <BaseModal
        class="mm-avatar-preview-dialog"
        :model-value="previewOpen"
        :title="t('profileAvatar.photoOf', { name: name?.trim() })"
        glass
        @update:model-value="changePreview"
      >
        <div class="mm-avatar-preview-content">
          <img
            v-if="source && !previewFailed"
            :src="source"
            :alt="t('profileAvatar.photoOf', { name: name?.trim() })"
            referrerpolicy="no-referrer"
            @error="previewFailed = true"
          />
          <p v-else role="status" class="mm-muted">{{ t('profileAvatar.photoUnavailable') }}</p>
        </div>
      </BaseModal>
    </Teleport>
  </span>
</template>
<style scoped>
.mm-account-avatar {
  display: inline-grid;
  place-items: center;
  overflow: hidden;
  flex-shrink: 0;
  position: relative;
  background: var(--mm-tint, var(--mm-raised));
  color: var(--mm-link);
}
.mm-account-avatar.mm-avatar-enabled {
  border-radius: 10px;
}
.mm-account-avatar img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: inherit;
}
.mm-avatar-preview-trigger {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
  border-radius: inherit;
  background: transparent;
  padding: 0;
  cursor: zoom-in;
}
.mm-avatar-preview-trigger:hover {
  box-shadow: inset 0 0 0 2px var(--mm-link);
}
.mm-avatar-preview-trigger:focus-visible {
  outline: var(--mm-focus-width) solid var(--mm-focus-ring);
  outline-offset: -2px;
}
.mm-avatar-preview-content {
  display: grid;
  justify-items: center;
  min-width: 0;
  gap: 0.75rem;
}
.mm-avatar-preview-content img {
  display: block;
  width: min(100%, 420px);
  max-height: min(65dvh, 420px);
  aspect-ratio: 1;
  object-fit: contain;
  border-radius: 16px;
  background: var(--mm-control-bg);
}
</style>
