<script setup lang="ts">
import { ref, watch, onBeforeUnmount } from 'vue';
import { useUserStore } from '~/core/stores/UserStore';
import { useI18n } from 'vue-i18n';
import { ProgressionService } from '../services/ProgressionService';
import LegacyMedal from './LegacyMedal.vue';
import { useProgressionStore } from '../utils/progressionStore';
const props = defineProps<{ accountId: string; accountName: string }>();
const emit = defineEmits<{ changed: [] }>();
const { t } = useI18n();
const session = useUserStore();
const expanded = ref(false);
const loading = ref(false);
const status = ref<boolean>();
const error = ref(false);
const success = ref(false);
const confirmOpen = ref(false);
let request = 0;
onBeforeUnmount(() => request++);
watch(
  () => [session.user.generation, props.accountId],
  () => {
    request++;
    expanded.value = false;
    confirmOpen.value = false;
    loading.value = false;
    status.value = undefined;
    error.value = false;
    success.value = false;
  },
  { flush: 'sync' },
);
async function load() {
  const index = ++request;
  loading.value = true;
  error.value = false;
  success.value = false;
  status.value = undefined;
  try {
    const result = await ProgressionService.legacy(props.accountId);
    if (request === index) status.value = result.granted;
  } catch {
    if (request === index) error.value = true;
  } finally {
    if (request === index) loading.value = false;
  }
}
function toggle() {
  if (loading.value) return;
  confirmOpen.value = false;
  expanded.value = !expanded.value;
  if (expanded.value) void load();
}
function beginChange() {
  if (status.value !== undefined && !loading.value) confirmOpen.value = true;
}
async function change() {
  if (status.value === undefined || loading.value) return;
  const granted = !status.value;
  const index = ++request;
  loading.value = true;
  confirmOpen.value = false;
  error.value = false;
  success.value = false;
  try {
    await ProgressionService.setLegacy(props.accountId, granted);
    const actual = await ProgressionService.legacy(props.accountId);
    if (request === index) {
      status.value = actual.granted;
      success.value = actual.granted === granted;
      error.value = !success.value;
      if (success.value) {
        emit('changed');
        if (props.accountId === session.user.id) void useProgressionStore().refresh();
      }
    }
  } catch {
    if (request === index) {
      status.value = undefined;
      error.value = true;
    }
  } finally {
    if (request === index) loading.value = false;
  }
}
</script>
<template>
  <div class="tw:min-w-0">
    <button
      type="button"
      class="mm-btn tw:text-xs"
      :aria-expanded="expanded"
      :disabled="loading"
      @click="toggle"
    >
      {{ t('progression.manageLegacy') }}
    </button>
    <div
      v-if="expanded"
      class="mm-glass-panel tw:mt-2 tw:min-w-0 tw:rounded-xl tw:border tw:border-amber-500/20 tw:p-2.5"
      :aria-busy="loading"
    >
      <div class="tw:flex tw:items-center tw:gap-2">
        <LegacyMedal :earned="status === true" class="tw:w-10!" />
        <p class="tw:min-w-0 tw:break-words tw:text-xs tw:font-bold tw:mb-0 tw:mt-0">
          {{
            status === undefined
              ? t('progression.legacy')
              : status
                ? t('progression.granted')
                : t('progression.notGranted')
          }}
        </p>
      </div>
      <p v-if="loading" role="status" class="mm-muted tw:mt-1 tw:text-xs tw:mb-0">
        {{ t('progression.loading') }}
      </p>
      <p v-if="error" role="alert" class="mm-error tw:mt-1 tw:text-xs tw:mb-0">
        {{ t('progression.legacyFailed') }}
      </p>
      <p v-if="success" role="status" class="tw:mt-1 tw:text-xs xp-success tw:mb-0">
        {{ t('progression.legacySaved') }}
      </p>
      <button
        v-if="status === undefined && !loading"
        class="mm-btn tw:mt-2 tw:text-xs"
        @click="load"
      >
        {{ t('progression.retry') }}
      </button>
      <button
        v-if="status !== undefined && !confirmOpen"
        class="mm-btn tw:mt-2 tw:text-xs"
        :disabled="loading"
        @click="beginChange"
      >
        {{ status ? t('progression.revoke') : t('progression.grant') }}
      </button>
      <div
        v-if="confirmOpen"
        class="tw:mt-2"
        role="group"
        :aria-label="t('progression.confirmChange')"
      >
        <p class="tw:break-words tw:text-xs tw:font-medium tw:mb-0 tw:mt-0">
          {{
            t(status ? 'progression.confirmRevoke' : 'progression.confirmGrant', {
              name: accountName,
            })
          }}
        </p>
        <div class="tw:mt-2 tw:flex tw:flex-wrap tw:gap-1">
          <button
            class="mm-btn tw:text-xs"
            :class="status ? 'mm-btn-danger' : 'mm-btn-primary'"
            @click="change"
          >
            {{ t('progression.confirmChange') }}
          </button>
          <button class="mm-btn tw:text-xs" @click="confirmOpen = false">
            {{ t('progression.cancel') }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.xp-success {
  color: #a7f3d0;
}
:global(:root[data-theme='light'] .xp-success) {
  color: #166448;
}
</style>
