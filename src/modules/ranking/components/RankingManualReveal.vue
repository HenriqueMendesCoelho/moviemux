<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import BaseConfirmDialog from '~/core/components/BaseConfirmDialog.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import service, { type RoundScope } from '../services/RankingRoundService';
import library from '../services/CollectionLibraryService';
const props = defineProps<{
  scope: RoundScope;
  roundNumber: number;
  eligible: boolean;
  hidden: boolean;
  blocked: boolean;
}>();
const emit = defineEmits<{
  revealed: [scope: RoundScope];
  interaction: [state: 'idle' | 'draft' | 'pending' | 'uncertain'];
  scopeLost: [status: number];
}>();
const { t } = useI18n();
const user = useUserStore();
const dialog = ref<InstanceType<typeof BaseConfirmDialog>>();
const dialogKey = ref(0);
const busy = ref(false);
const uncertain = ref(false);
const confirming = ref(false);
const verified = ref<boolean | null>(null);
let generation = 0;
let read: AbortController | undefined;
const allowed = computed(
  () =>
    props.hidden &&
    props.eligible &&
    verified.value !== false &&
    user.user.isLoged &&
    !uncertain.value,
);
function state() {
  emit(
    'interaction',
    busy.value ? 'pending' : uncertain.value ? 'uncertain' : confirming.value ? 'draft' : 'idle',
  );
}
watch([busy, uncertain, confirming], state, { flush: 'sync' });
function clear() {
  generation++;
  read?.abort();
  dialogKey.value++;
  busy.value = false;
  uncertain.value = false;
  confirming.value = false;
  verified.value = null;
}
watch(
  [
    () => props.scope.rankingId,
    () => props.scope.entryId,
    () => props.scope.roundId,
    () => user.user.generation,
    () => user.user.isLoged,
  ],
  clear,
  { flush: 'sync' },
);
watch(
  () => props.eligible,
  (eligible) => {
    if (!eligible && confirming.value) {
      confirming.value = false;
      dialogKey.value++;
    }
    if (eligible && !busy.value && !uncertain.value) verified.value = null;
  },
  { flush: 'sync' },
);
onBeforeUnmount(clear);
function ask() {
  if (!allowed.value || props.blocked || busy.value || confirming.value) return;
  confirming.value = true;
  void dialog.value?.show({
    title: () => t('rankingRoundPanel.revealAction'),
    message: () => t('rankingRoundPanel.revealWarning'),
    ok: () => t('rankingRoundPanel.revealAction'),
    focus: 'cancel',
  });
}
function complete(scope: RoundScope) {
  uncertain.value = false;
  verified.value = false;
  emit('revealed', scope);
}
async function reveal() {
  if (!confirming.value) return;
  confirming.value = false;
  if (!allowed.value || props.blocked || busy.value) return;
  const started = generation,
    scope = { ...props.scope },
    number = props.roundNumber;
  busy.value = true;
  try {
    await service.reveal(scope, number);
    if (started === generation) complete(scope);
  } catch {
    if (started === generation) uncertain.value = true;
  } finally {
    if (started === generation) busy.value = false;
  }
}
async function check() {
  if (!uncertain.value || busy.value || !user.user.isLoged) return;
  const started = generation,
    scope = { ...props.scope },
    number = props.roundNumber;
  read = new AbortController();
  busy.value = true;
  try {
    const page = await library.rounds(scope.rankingId, scope.entryId, number + 1, read.signal);
    if (started !== generation) return;
    const current = page.items.find((r) => r.round_id === scope.roundId && r.number === number);
    if (!current) return;
    if (current.revealed === true) complete(scope);
    else {
      verified.value = current.revealed === false && current.can_reveal === true;
      uncertain.value = false;
    }
  } catch (e) {
    if (started !== generation) return;
    const status = (e as { response?: { status?: number } })?.response?.status;
    if (status === 401 || status === 403 || status === 404) emit('scopeLost', status);
  } finally {
    if (started === generation) busy.value = false;
  }
}
</script>
<template>
  <section
    v-if="(allowed || uncertain || busy) && hidden"
    class="mm-manual-reveal"
    :aria-busy="busy"
  >
    <div>
      <h4>{{ t('rankingRoundPanel.revealHeading') }}</h4>
      <p>
        {{ t(uncertain ? 'rankingRoundPanel.revealUnconfirmed' : 'rankingRoundPanel.revealHint') }}
      </p>
    </div>
    <button v-if="uncertain" type="button" class="mm-button" :disabled="busy" @click="check">
      {{ t('rankingRoundPanel.revealCheck') }}
    </button>
    <button
      v-else
      type="button"
      class="mm-button mm-button-primary mm-reveal-action"
      :disabled="blocked || busy || confirming"
      @click="ask"
    >
      <BaseIcon name="eye" />{{ t('rankingRoundPanel.revealAction') }}
    </button>
    <BaseConfirmDialog :key="dialogKey" ref="dialog" @ok="reveal" @cancel="confirming = false" />
  </section>
</template>
<style scoped>
.mm-manual-reveal {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
  border: 1px solid var(--mm-border);
  border-radius: 14px;
  padding: 12px 14px;
  background: var(--mm-surface);
}
.mm-manual-reveal h4 {
  margin: 0 0 4px;
}
.mm-manual-reveal p {
  margin: 0;
  color: var(--mm-muted);
  line-height: 1.5;
  font-size: 0.84rem;
}
.mm-manual-reveal > div {
  flex: 1 1 180px;
  min-width: 0;
}
.mm-reveal-action {
  min-height: 44px;
  gap: 8px;
}
@media (max-width: 500px) {
  .mm-reveal-action {
    width: 100%;
  }
}
</style>
