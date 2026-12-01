<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRuntimeConfig } from '#imports';
import BaseModal from '~/core/components/BaseModal.vue';
import BaseConfirmDialog from '~/core/components/BaseConfirmDialog.vue';
import { useUserStore } from '~/core/stores/UserStore';
import { useProgressionStore } from '~/modules/progression/utils/progressionStore';
import { useCollectionEntryChanges } from '../composables/useCollectionEntryChanges';
import { rankingIdPattern } from '../services/RankingService';
import RankingCatalogPicker from './RankingCatalogPicker.vue';
import type { ImportReceipt } from '../services/RankingTmdbPickerService';

const props = defineProps<{ open: boolean; rankingId: string; canAdd: boolean }>();
const emit = defineEmits<{ requestClose: []; hide: []; scopeLost: [status: number] }>();
const { t } = useI18n();
const user = useUserStore();
const changes = useCollectionEntryChanges();
const progression = useProgressionStore();
const config = useRuntimeConfig();
const providerEnabled = computed(() => String(config.public.rankingTmdbPickerEnabled) === 'true');
const allowed = computed(() => props.canAdd && user.user.isLoged);
const visible = computed(() => props.open && allowed.value);
const interaction = ref<'idle' | 'draft' | 'pending' | 'uncertain'>('idle');
const confirmDialog = ref<InstanceType<typeof BaseConfirmDialog>>();
const pickerKey = ref(0);
const success = ref<'added' | 'present' | ''>('');
const busyNotice = ref(false);
let decision: ((value: boolean) => void) | undefined;
let replacingPicker = false;

function settle(value: boolean) {
  const resolve = decision;
  decision = undefined;
  resolve?.(value);
}
function reset() {
  settle(false);
  interaction.value = 'idle';
  busyNotice.value = false;
  success.value = '';
  pickerKey.value++;
}
watch([visible, () => props.rankingId, () => user.user.generation], reset, { flush: 'sync' });
onBeforeUnmount(reset);
function changed(state: typeof interaction.value) {
  if (replacingPicker) return;
  interaction.value = state;
  if (state === 'draft') success.value = '';
  if (state !== 'pending') busyNotice.value = false;
}
function allowDismiss(): boolean | Promise<boolean> {
  if (!visible.value || interaction.value === 'idle') return true;
  if (interaction.value === 'pending') {
    busyNotice.value = true;
    return false;
  }
  if (decision || !confirmDialog.value) return false;
  const uncertain = interaction.value === 'uncertain';
  const answer = new Promise<boolean>((resolve) => {
    decision = resolve;
  });
  void confirmDialog.value.show({
    title: () =>
      t(uncertain ? 'rankingTmdbPicker.uncertainLeaveTitle' : 'rankingTmdbPicker.discardTitle'),
    message: () =>
      t(uncertain ? 'rankingTmdbPicker.uncertainLeaveHint' : 'rankingTmdbPicker.discardHint'),
    ok: () => t(uncertain ? 'rankingTmdbPicker.leaveAnyway' : 'rankingTmdbPicker.discard'),
    cancel: () => t('rankingTmdbPicker.stay'),
    persistent: false,
  });
  return answer;
}
function imported(receipt: ImportReceipt & { rankingId: string }) {
  if (
    !visible.value ||
    receipt.rankingId !== props.rankingId ||
    !rankingIdPattern.test(receipt.entryId) ||
    !['new', 'existing', 'verified'].includes(receipt.disposition)
  )
    return;
  changes.record(receipt.rankingId, receipt);
  void progression.refresh();
  replacingPicker = true;
  interaction.value = 'idle';
  busyNotice.value = false;
  success.value = receipt.disposition === 'new' ? 'added' : 'present';
  pickerKey.value++;
  void nextTick(() => {
    replacingPicker = false;
  });
}
function denied(status: number) {
  reset();
  emit('scopeLost', status);
}
defineExpose({ allowDismiss });
</script>

<template>
  <BaseModal
    :model-value="visible"
    :title="t('rankingCatalogPicker.title')"
    :request-close="() => emit('requestClose')"
    wide
    class="mm-collection-add-dialog"
    @hide="emit('hide')"
  >
    <template v-if="visible">
      <p v-if="success" class="mm-collection-add-success" role="status">
        {{ t('rankingCatalogPicker.' + success) }}
      </p>
      <p v-if="busyNotice" role="status">{{ t('rankingTmdbPicker.busyLeave') }}</p>
      <RankingCatalogPicker
        :key="pickerKey"
        :ranking-id="rankingId"
        :can-add="canAdd"
        :provider-enabled="providerEnabled"
        auto-open
        dialog-mode
        @imported="imported"
        @interaction="changed"
        @scope-lost="denied"
      />
      <NuxtLink
        v-if="user.isAdmin"
        :to="`/movies/collections/${rankingId}/add`"
        class="mm-button mm-collection-add-manual"
        >{{ t('rankingDetail.manualCatalog') }}</NuxtLink
      >
      <BaseConfirmDialog ref="confirmDialog" @ok="settle(true)" @cancel="settle(false)" />
    </template>
  </BaseModal>
</template>

<style scoped>
.mm-collection-add-dialog :deep(> .mm-modal-content) {
  padding: clamp(16px, 3vw, 24px);
}
.mm-collection-add-dialog :deep(> .mm-modal-content > .mm-modal-header) {
  position: sticky;
  top: 0;
  z-index: 2;
  flex-wrap: nowrap;
  gap: 8px;
  margin: -4px 0 12px;
  padding-block: 4px;
  background: var(--mm-overlay-bg);
  border-radius: var(--mm-control-radius);
}
.mm-collection-add-dialog :deep(> .mm-modal-content > .mm-modal-header h2) {
  flex: 1 1 0;
  font-size: clamp(1.2rem, 5vw, 1.65rem);
}
@supports (backdrop-filter: blur(12px)) {
  .mm-collection-add-dialog :deep(> .mm-modal-content > .mm-modal-header) {
    background: var(--mm-popup-strong-glass);
    backdrop-filter: blur(12px);
  }
}
@media (prefers-reduced-transparency: reduce) {
  .mm-collection-add-dialog :deep(> .mm-modal-content > .mm-modal-header) {
    background: var(--mm-overlay-bg);
    backdrop-filter: none;
  }
}
@media (forced-colors: active) {
  .mm-collection-add-dialog :deep(> .mm-modal-content > .mm-modal-header) {
    background: Canvas;
    color: CanvasText;
    backdrop-filter: none;
  }
}
.mm-collection-add-success {
  margin: 0 0 12px;
  padding: 10px 12px;
  border-radius: var(--mm-control-radius);
  border: 1px solid var(--mm-tint-border);
  background: var(--mm-tint);
  color: var(--mm-text);
}
.mm-collection-add-manual {
  margin-top: 12px;
  min-height: 44px;
  padding-inline: 12px;
}
</style>
