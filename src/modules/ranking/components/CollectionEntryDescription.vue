<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import BaseIcon from '~/core/components/BaseIcon.vue';
import library from '../services/CollectionLibraryService';
import {
  ENTRY_DESCRIPTION_LIMIT,
  isValidEntryDescription,
  normalizeEntryDescription,
} from '../utils/entryDescription';

const props = defineProps<{
  rankingId: string;
  entryId: string;
  description: string | null;
  canEdit: boolean;
  blockWrite?: boolean;
}>();
const emit = defineEmits<{
  updated: [description: string | null, canEdit: boolean];
  interaction: [state: 'idle' | 'draft' | 'pending' | 'uncertain'];
  scopeLost: [status: number];
}>();
const user = useUserStore();
const { t } = useI18n();
const editing = ref(false);
const current = ref(props.description);
const draft = ref(props.description ?? '');
const pending = ref(false);
const uncertain = ref(false);
const authorized = ref(false);
const feedback = ref('');
let epoch = 0;
let request: AbortController | undefined;
const dirty = computed(
  () => editing.value && normalizeEntryDescription(draft.value) !== current.value,
);
const count = computed(() => Array.from(normalizeEntryDescription(draft.value) ?? '').length);
const valid = computed(() => isValidEntryDescription(draft.value));
const permitted = computed(() => authorized.value && props.canEdit && user.user.isLoged);
watch(
  [pending, uncertain, dirty],
  () =>
    emit(
      'interaction',
      pending.value ? 'pending' : uncertain.value ? 'uncertain' : dirty.value ? 'draft' : 'idle',
    ),
  { flush: 'sync' },
);
function reset() {
  epoch++;
  request?.abort();
  editing.value = false;
  pending.value = false;
  uncertain.value = false;
  authorized.value = props.canEdit && user.user.isLoged;
  current.value = props.description;
  draft.value = props.description ?? '';
  feedback.value = '';
}
watch(
  [
    () => props.rankingId,
    () => props.entryId,
    () => user.user.generation,
    () => user.user.isLoged,
    () => props.canEdit,
  ],
  reset,
  { immediate: true, flush: 'sync' },
);
watch(
  () => props.description,
  (note) => {
    if (!dirty.value && !pending.value && !uncertain.value) {
      current.value = note;
      draft.value = note ?? '';
    }
  },
);
onBeforeUnmount(() => {
  epoch++;
  request?.abort();
});
function edit() {
  if (!permitted.value || props.blockWrite) return;
  feedback.value = '';
  draft.value = current.value ?? '';
  editing.value = true;
}
function cancel() {
  if (pending.value || uncertain.value) return;
  editing.value = false;
  draft.value = current.value ?? '';
  feedback.value = '';
}
function failed(error: unknown) {
  const status = (error as { response?: { status?: number } })?.response?.status;
  if (status === 401 || status === 403 || status === 404) {
    authorized.value = false;
    editing.value = false;
    current.value = null;
    draft.value = '';
    uncertain.value = false;
    emit('scopeLost', status);
  } else if (status === 400 || status === 422) feedback.value = 'entryDescriptionInvalid';
  else {
    uncertain.value = true;
    feedback.value = 'entryDescriptionUnknown';
  }
}
async function save() {
  if (
    !permitted.value ||
    props.blockWrite ||
    !dirty.value ||
    !valid.value ||
    pending.value ||
    uncertain.value
  )
    return;
  const started = epoch;
  request = new AbortController();
  pending.value = true;
  feedback.value = '';
  try {
    const result = await library.saveEntryDescription(
      props.rankingId,
      props.entryId,
      draft.value,
      request.signal,
    );
    if (started !== epoch) return;
    current.value = result;
    draft.value = result ?? '';
    editing.value = false;
    feedback.value = 'entryDescriptionSaved';
    emit('updated', result, true);
  } catch (error) {
    if (started === epoch) failed(error);
  } finally {
    if (started === epoch) pending.value = false;
  }
}
async function reconcile() {
  if (!permitted.value || pending.value || !uncertain.value) return;
  const started = epoch;
  request = new AbortController();
  pending.value = true;
  try {
    const detail = await library.detail(props.rankingId, props.entryId, request.signal);
    if (started !== epoch) return;
    if (detail.entry_description === undefined) throw new Error('Missing entry description');
    current.value = detail.entry_description;
    draft.value = current.value ?? '';
    authorized.value = detail.can_edit_entry_description === true;
    editing.value = false;
    uncertain.value = false;
    feedback.value = '';
    emit('updated', current.value, authorized.value);
  } catch (error) {
    if (started === epoch) failed(error);
  } finally {
    if (started === epoch) pending.value = false;
  }
}
</script>

<template>
  <section
    v-if="current || permitted"
    class="mm-entry-description"
    :aria-busy="pending"
    aria-labelledby="entry-description-heading"
  >
    <header>
      <div>
        <h2 id="entry-description-heading">
          {{ t('rankingDetail.entryDescriptionTitle') }}
        </h2>
        <p>{{ t('rankingDetail.entryDescriptionHint') }}</p>
      </div>
      <button
        v-if="permitted && !editing"
        type="button"
        class="mm-button"
        :disabled="blockWrite"
        @click="edit"
      >
        <BaseIcon name="edit" />{{ t('rankingDetail.entryDescriptionEdit') }}
      </button>
    </header>
    <form v-if="editing && permitted" @submit.prevent="save">
      <label for="collection-entry-description">{{
        t('rankingDetail.entryDescriptionTitle')
      }}</label>
      <textarea
        id="collection-entry-description"
        v-model="draft"
        class="mm-input"
        rows="4"
        :disabled="pending || uncertain"
        :aria-invalid="!valid"
        aria-describedby="entry-description-count"
      />
      <div class="mm-entry-description-actions">
        <span id="entry-description-count" :class="{ invalid: !valid }">{{
          t('rankingDetail.entryDescriptionCount', { count, limit: ENTRY_DESCRIPTION_LIMIT })
        }}</span>
        <div>
          <button
            v-if="uncertain"
            type="button"
            class="mm-button"
            :disabled="pending"
            @click="reconcile"
          >
            {{ t('rankingDetail.entryDescriptionRefresh') }}
          </button>
          <template v-else>
            <button type="button" class="mm-button" :disabled="pending" @click="cancel">
              {{ t('rankingDetail.entryDescriptionCancel') }}
            </button>
            <button
              type="submit"
              class="mm-button mm-button-primary"
              :disabled="blockWrite || pending || !valid || !dirty"
            >
              {{ t('rankingDetail.entryDescriptionSave') }}
            </button>
          </template>
        </div>
      </div>
    </form>
    <p v-else-if="current" class="mm-entry-description-text">{{ current }}</p>
    <p v-else class="mm-entry-description-empty">{{ t('rankingDetail.entryDescriptionEmpty') }}</p>
    <p v-if="feedback" role="status">{{ t('rankingDetail.' + feedback) }}</p>
  </section>
</template>

<style scoped>
.mm-entry-description {
  display: grid;
  gap: 15px;
  border: 1px solid var(--mm-border);
  border-radius: var(--mm-radius, 18px);
  background: var(--mm-glass, var(--mm-surface));
  padding: clamp(16px, 3vw, 24px);
  margin-block: 16px;
  min-width: 0;
}
header,
.mm-entry-description-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
h2 {
  font-size: 1.05rem;
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
}
header p,
.mm-entry-description-empty,
#entry-description-count {
  font-size: 0.875rem;
  color: var(--mm-muted);
  margin: 5px 0 0;
}
.mm-entry-description-text {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  margin: 0;
  line-height: 1.65;
}
form {
  display: grid;
  gap: 10px;
}
label {
  font-size: 0.875rem;
  font-weight: 600;
}
textarea {
  resize: vertical;
  width: 100%;
  box-sizing: border-box;
  min-height: 100px;
}
.mm-entry-description-actions > div {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.invalid {
  color: var(--mm-danger, #dc2626) !important;
}
@media (max-width: 520px) {
  .mm-entry-description-actions > div {
    width: 100%;
  }
  .mm-entry-description-actions button {
    flex: 1;
  }
}
</style>
