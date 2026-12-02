<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, useId, watch } from 'vue';
import { useUserStore } from '~/core/stores/UserStore';
import { useI18n } from 'vue-i18n';
import BaseModal from '~/core/components/BaseModal.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import { ProgressionService } from '../services/ProgressionService';
import { isProgressionId } from '../utils/progressionContract';
import LegacyMedal from './LegacyMedal.vue';
import { useProgressionStore } from '../utils/progressionStore';
const props = defineProps<{ accountId: string; accountName: string; disabled?: boolean }>();
const emit = defineEmits<{ changed: [] }>();
const { t } = useI18n();
const session = useUserStore();
const scope = computed(() =>
  session.user.isLoged &&
  session.isAdmin &&
  session.user.id &&
  session.user.generation &&
  isProgressionId(props.accountId)
    ? `${session.user.id}:${session.user.generation}:${props.accountId}`
    : '',
);
const expanded = ref(false),
  loading = ref(false),
  error = ref(false),
  success = ref(false),
  confirmOpen = ref(false);
const status = ref<boolean>();
const query = ref('');
const searchId = useId();
const search = ref<HTMLInputElement>();
const visible = computed(() =>
  t('progression.legacy').toLocaleLowerCase().includes(query.value.trim().toLocaleLowerCase()),
);
let request = 0;
let disposed = false;
function current(index: number, account: string) {
  return !disposed && expanded.value && !!account && scope.value === account && request === index;
}
function close() {
  request++;
  expanded.value = false;
  confirmOpen.value = false;
  loading.value = false;
  status.value = undefined;
  error.value = false;
  success.value = false;
  query.value = '';
}
watch(scope, close, { flush: 'sync' });
watch(query, () => {
  confirmOpen.value = false;
});
onBeforeUnmount(() => {
  disposed = true;
  request++;
});
async function load() {
  if (!scope.value || !expanded.value || loading.value) return;
  const index = ++request,
    account = scope.value,
    target = props.accountId;
  loading.value = true;
  error.value = false;
  success.value = false;
  status.value = undefined;
  confirmOpen.value = false;
  try {
    const result = await ProgressionService.legacy(target);
    if (current(index, account)) status.value = result.granted;
  } catch {
    if (current(index, account)) error.value = true;
  } finally {
    if (current(index, account)) loading.value = false;
  }
}
async function show() {
  if (!scope.value || props.disabled || expanded.value) return;
  expanded.value = true;
  void load();
  await nextTick();
  await nextTick();
  if (expanded.value) search.value?.focus({ preventScroll: true });
}
function setOpen(value: boolean) {
  if (!value) close();
}
function beginChange() {
  if (
    expanded.value &&
    scope.value &&
    status.value !== undefined &&
    !loading.value &&
    visible.value
  )
    confirmOpen.value = true;
}
async function change() {
  if (
    !expanded.value ||
    !scope.value ||
    !confirmOpen.value ||
    !visible.value ||
    status.value === undefined ||
    loading.value
  )
    return;
  const granted = !status.value,
    index = ++request,
    account = scope.value,
    target = props.accountId;
  loading.value = true;
  confirmOpen.value = false;
  error.value = false;
  success.value = false;
  status.value = undefined;
  try {
    await ProgressionService.setLegacy(target, granted);
    if (!current(index, account)) return;
    const actual = await ProgressionService.legacy(target);
    if (!current(index, account)) return;
    if (actual.granted !== granted) {
      error.value = true;
      return;
    }
    status.value = actual.granted;
    success.value = true;
    emit('changed');
    if (target === session.user.id) void useProgressionStore().refresh();
  } catch {
    if (current(index, account)) {
      status.value = undefined;
      error.value = true;
    }
  } finally {
    if (current(index, account)) loading.value = false;
  }
}
</script>
<template>
  <template v-if="scope">
    <button
      type="button"
      class="mm-btn mm-admin-medal-trigger"
      aria-haspopup="dialog"
      :aria-expanded="expanded"
      :aria-disabled="disabled === true"
      @click="show"
    >
      {{ t('progression.manageMedals') }}
    </button>
    <BaseModal
      :model-value="expanded"
      :title="t('progression.manageMedals')"
      @update:model-value="setOpen"
    >
      <section v-if="expanded" class="mm-admin-medal-dialog" :aria-busy="loading">
        <p class="mm-medal-account">
          <span>{{ t('progression.medalAccount') }}</span
          ><strong>{{ accountName }}</strong>
        </p>
        <div class="mm-medal-search">
          <label :for="searchId">{{ t('progression.medalSearch') }}</label>
          <div class="mm-toolbar-search-control">
            <input
              :id="searchId"
              ref="search"
              v-model="query"
              type="search"
              class="mm-toolbar-search-input"
              :placeholder="t('progression.medalSearch')"
            /><BaseIcon name="search" aria-hidden="true" />
          </div>
        </div>
        <p v-if="!visible" class="mm-muted" role="status">{{ t('progression.medalEmpty') }}</p>
        <article
          v-else
          class="mm-admin-medal-item tw:rounded-xl tw:border tw:border-mm-border tw:bg-mm-glass-raised"
        >
          <div class="mm-medal-identity">
            <LegacyMedal :earned="status === true" class="mm-medal-art" />
            <div>
              <h3>{{ t('progression.legacy') }}</h3>
              <p
                v-if="status !== undefined"
                class="mm-medal-status"
                :class="{ 'mm-medal-granted': status }"
              >
                {{ t(status ? 'progression.granted' : 'progression.notGranted') }}
              </p>
              <p v-else-if="loading" class="mm-muted" role="status">
                {{ t('progression.loading') }}
              </p>
            </div>
          </div>
          <p class="mm-muted mm-medal-description">{{ t('progression.legacyDescription') }}</p>
          <p v-if="error" role="alert" class="mm-error">{{ t('progression.legacyFailed') }}</p>
          <p v-if="success" role="status" class="xp-success">{{ t('progression.legacySaved') }}</p>
          <button
            v-if="status === undefined && !loading"
            type="button"
            class="mm-btn"
            @click="load"
          >
            {{ t('progression.retry') }}
          </button>
          <button
            v-if="status !== undefined && !confirmOpen"
            type="button"
            class="mm-btn mm-admin-medal-change"
            :class="status ? 'mm-btn-danger' : 'mm-btn-primary'"
            :disabled="loading"
            @click="beginChange"
          >
            {{ t(status ? 'progression.revoke' : 'progression.grant') }}
          </button>
          <div
            v-if="confirmOpen"
            class="mm-medal-confirm"
            role="group"
            :aria-label="t('progression.confirmChange')"
          >
            <p>
              {{
                t(status ? 'progression.confirmRevoke' : 'progression.confirmGrant', {
                  name: accountName,
                })
              }}
            </p>
            <div class="mm-actions">
              <button type="button" class="mm-btn" @click="confirmOpen = false">
                {{ t('progression.cancel') }}</button
              ><button
                type="button"
                class="mm-btn mm-admin-medal-confirm"
                :class="status ? 'mm-btn-danger' : 'mm-btn-primary'"
                @click="change"
              >
                {{ t('progression.confirmChange') }}
              </button>
            </div>
          </div>
        </article>
      </section>
    </BaseModal>
  </template>
</template>
<style scoped>
.mm-admin-medal-trigger {
  white-space: nowrap;
  min-height: 44px;
  flex-shrink: 0;
}
.mm-admin-medal-trigger[aria-disabled='true'] {
  cursor: not-allowed;
  opacity: 0.55;
}
.mm-admin-medal-dialog {
  display: grid;
  gap: 16px;
  min-width: 0;
}
.mm-admin-medal-dialog p {
  margin: 0;
  overflow-wrap: anywhere;
}
.mm-medal-account {
  display: grid;
  gap: 4px;
}
.mm-medal-account span,
.mm-medal-search label {
  font-size: 0.8rem;
  color: var(--mm-muted);
  font-weight: 600;
}
.mm-medal-account strong {
  font-size: 1rem;
}
.mm-medal-search {
  display: grid;
  gap: 5px;
  min-width: 0;
}
.mm-medal-search .mm-toolbar-search-control {
  display: flex;
  align-items: center;
  gap: 8px;
}
.mm-medal-search .mm-toolbar-search-input {
  flex: 1;
  min-width: 0;
  min-height: 44px;
}
.mm-medal-search svg {
  flex: none;
  margin-inline-end: 10px;
  color: var(--mm-muted);
}
.mm-admin-medal-item {
  display: grid;
  gap: 12px;
  min-width: 0;
  padding: 14px;
  border-color: var(--mm-border);
  background: var(--mm-glass-raised);
}
.mm-medal-identity {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.mm-medal-art {
  width: 64px;
  flex: none;
}
.mm-medal-identity h3 {
  margin: 0 0 4px;
  font-size: 1.05rem;
}
.mm-medal-status {
  font-size: 0.85rem;
  color: var(--mm-muted);
}
.mm-medal-granted,
.xp-success {
  color: var(--mm-link);
  font-weight: 600;
}
.mm-medal-description {
  font-size: 0.84rem;
  line-height: 1.45;
}
.mm-medal-confirm {
  display: grid;
  gap: 10px;
  padding: 10px;
  border: 1px solid var(--mm-border);
  border-radius: 12px;
  background: var(--mm-raised);
}
.mm-medal-confirm .mm-actions {
  margin: 0;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: flex-end;
}
.mm-admin-medal-dialog .mm-btn {
  min-height: 44px;
  white-space: normal;
  justify-self: start;
}
</style>
