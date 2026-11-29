<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import { validRankingName } from '../services/RankingService';
import service from '../services/RankingNameService';
const props = defineProps<{ rankingId: string; blockWrite?: boolean }>();
const emit = defineEmits<{
  saved: [name: string];
  interaction: [state: 'idle' | 'draft' | 'pending' | 'uncertain'];
  scopeLost: [status: number];
}>();
const { t } = useI18n();
const user = useUserStore();
const authorized = ref(false),
  current = ref<string | null>(null),
  draft = ref(''),
  saving = ref(false),
  uncertain = ref(false),
  feedback = ref('');
let epoch = 0;
let controller: AbortController | undefined;
const dirty = computed(() => authorized.value && draft.value.trim() !== (current.value ?? ''));
watch(
  [saving, uncertain, dirty],
  () =>
    emit(
      'interaction',
      saving.value ? 'pending' : uncertain.value ? 'uncertain' : dirty.value ? 'draft' : 'idle',
    ),
  { flush: 'sync' },
);
function status(error: unknown) {
  return (error as { response?: { status?: number } })?.response?.status;
}
function clear() {
  epoch++;
  controller?.abort();
  authorized.value = false;
  current.value = null;
  draft.value = '';
  saving.value = false;
  uncertain.value = false;
  feedback.value = '';
}
async function read() {
  if (!user.user.isLoged) return;
  const started = epoch;
  controller?.abort();
  controller = new AbortController();
  try {
    const name = await service.settings(props.rankingId, controller.signal);
    if (started !== epoch) return;
    authorized.value = true;
    current.value = name;
    draft.value = name ?? '';
    uncertain.value = false;
    if (name !== null) emit('saved', name);
  } catch (error) {
    if (started !== epoch) return;
    const code = status(error);
    if (code === 401 || code === 403 || code === 404) {
      const old = authorized.value;
      clear();
      if (old) emit('scopeLost', code);
    } else feedback.value = 'unavailable';
  }
}
watch(
  [() => props.rankingId, () => user.user.generation, () => user.user.isLoged],
  () => {
    clear();
    void read();
  },
  { immediate: true, flush: 'sync' },
);
onBeforeUnmount(clear);
async function save() {
  if (
    !authorized.value ||
    props.blockWrite ||
    saving.value ||
    uncertain.value ||
    !dirty.value ||
    !validRankingName(draft.value)
  )
    return;
  const started = epoch,
    desired = draft.value.trim();
  saving.value = true;
  feedback.value = '';
  try {
    const name = await service.save(props.rankingId, desired);
    if (started !== epoch) return;
    current.value = name;
    draft.value = name;
    feedback.value = 'saved';
    emit('saved', name);
  } catch (error) {
    if (started !== epoch) return;
    const code = status(error);
    if (code === 401 || code === 403 || code === 404) {
      clear();
      emit('scopeLost', code);
    } else if (code === 400) feedback.value = 'invalid';
    else {
      uncertain.value = true;
      feedback.value = 'unknown';
    }
  } finally {
    if (started === epoch) saving.value = false;
  }
}
</script>
<template>
  <section v-if="authorized" class="mm-name-settings" :aria-busy="saving">
    <h2>{{ t('rankingDetail.collectionName') }}</h2>
    <form @submit.prevent="save">
      <label for="collection-name">{{ t('rankingDetail.collectionName') }}</label>
      <input
        id="collection-name"
        v-model="draft"
        :disabled="saving || uncertain"
        autocomplete="off"
      />
      <button
        class="mm-button mm-button-primary"
        type="submit"
        :disabled="blockWrite || saving || uncertain || !dirty || !validRankingName(draft)"
      >
        {{ t('rankingDetail.saveName') }}
      </button>
      <button v-if="uncertain" class="mm-button" type="button" @click="read">
        {{ t('rankingDetail.retry') }}
      </button>
    </form>
    <p v-if="feedback" role="status">{{ t('rankingDetail.name_' + feedback) }}</p>
  </section>
</template>
<style scoped>
.mm-name-settings {
  padding: 24px;
  border: 1px solid var(--mm-border);
  border-radius: 18px;
  background: var(--mm-surface);
}
h2 {
  margin: 0 0 20px;
}
form {
  display: flex;
  align-items: end;
  gap: 12px;
  flex-wrap: wrap;
}
label {
  flex-basis: 100%;
  color: var(--mm-muted);
  font-size: 0.875rem;
}
input {
  flex: 1 1 240px;
  min-width: 0;
  min-height: 44px;
  padding: 10px 12px;
  color: var(--mm-text);
  border: 1px solid var(--mm-border);
  border-radius: 10px;
  background: var(--mm-raised);
}
</style>
