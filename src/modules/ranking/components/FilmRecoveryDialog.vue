<script setup lang="ts">
import { nextTick, onBeforeUnmount, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import BaseModal from '~/core/components/BaseModal.vue';

const { t } = useI18n();
const open = ref(false);
const cancel = ref<HTMLButtonElement>();
let resolve: ((confirmed: boolean) => void) | undefined;

function answer(confirmed: boolean) {
  const decision = resolve;
  resolve = undefined;
  open.value = false;
  decision?.(confirmed);
}
function ask(): Promise<boolean> {
  if (resolve) return Promise.resolve(false);
  const result = new Promise<boolean>((decision) => {
    resolve = decision;
  });
  open.value = true;
  void nextTick(() => nextTick(() => cancel.value?.focus()));
  return result;
}
onBeforeUnmount(() => answer(false));
defineExpose({ ask, cancel: () => answer(false) });
</script>

<template>
  <BaseModal
    :model-value="open"
    :title="t('rankingEntryRecovery.reincludeTitle')"
    :request-close="() => answer(false)"
    strong
    glass
    @hide="answer(false)"
  >
    <p>{{ t('rankingEntryRecovery.reincludeHint') }}</p>
    <footer class="mm-recover-actions">
      <button
        ref="cancel"
        type="button"
        class="mm-button mm-button-ghost mm-recover-cancel"
        @click="answer(false)"
      >
        {{ t('components.cancel') }}
      </button>
      <button type="button" class="mm-button mm-recover-confirm" @click="answer(true)">
        {{ t('rankingEntryRecovery.reincludeConfirm') }}
      </button>
    </footer>
  </BaseModal>
</template>

<style scoped>
.mm-recover-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 20px;
}
.mm-recover-actions button {
  flex: 0 1 auto;
  white-space: nowrap;
}
.mm-recover-confirm {
  color: var(--mm-success-text, #78dca0);
  background: color-mix(in srgb, currentColor 10%, transparent);
  border: 1px solid color-mix(in srgb, currentColor 35%, transparent);
}
:global(:root[data-theme='light']) .mm-recover-confirm {
  color: var(--mm-success-text, #087840);
}
.mm-recover-cancel {
  color: var(--mm-danger-text);
}
@media (max-width: 480px) {
  .mm-recover-actions button {
    flex: 1;
    min-width: 0;
    padding-inline: 8px;
  }
}
</style>
