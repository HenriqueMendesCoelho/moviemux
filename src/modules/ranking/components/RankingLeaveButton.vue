<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useUserStore } from '~/core/stores/UserStore';
import BaseConfirmDialog from '~/core/components/BaseConfirmDialog.vue';
import api from '~/core/http';
import { rankingIdPattern } from '../services/RankingService';
const props = defineProps<{ rankingId: string; allowed: boolean }>();
const emit = defineEmits<{ pending: [value: boolean]; scopeLost: [status: number] }>();
const { t } = useI18n();
const user = useUserStore();
const router = useRouter();
const dialog = ref<InstanceType<typeof BaseConfirmDialog>>();
const busy = ref(false),
  feedback = ref('');
let generation = 0;
function reset() {
  generation++;
  busy.value = false;
  feedback.value = '';
  emit('pending', false);
}
watch(
  [() => props.rankingId, () => props.allowed, () => user.user.generation, () => user.user.isLoged],
  reset,
  { flush: 'sync' },
);
onBeforeUnmount(reset);
function ask() {
  if (!props.allowed || busy.value || !dialog.value) return;
  void dialog.value.show({
    title: () => t('rankingDetail.leaveCollection'),
    message: () => t('rankingDetail.leaveCollectionWarning'),
    ok: () => t('rankingDetail.leaveCollection'),
    cancel: () => t('rankings.stay'),
    focus: 'cancel',
  });
}
async function leave() {
  if (!props.allowed || busy.value || !rankingIdPattern.test(props.rankingId)) return;
  const started = generation;
  busy.value = true;
  feedback.value = '';
  emit('pending', true);
  try {
    const response = await api.delete(`/movies/collections/${props.rankingId}/membership/self`);
    if (started !== generation) return;
    if (response.status !== 204) throw new Error('Unconfirmed leave');
    busy.value = false;
    emit('pending', false);
    await router.push('/movies/collections');
  } catch (error) {
    if (started !== generation) return;
    const status = (error as { response?: { status?: number } })?.response?.status;
    if (status === 401 || status === 403 || status === 404 || status === 409)
      emit('scopeLost', status);
    feedback.value = 'leaveFailed';
  } finally {
    if (started === generation) {
      busy.value = false;
      emit('pending', false);
    }
  }
}
</script>
<template>
  <section v-if="allowed" class="mm-leave-collection">
    <h2>{{ t('rankingDetail.leaveCollection') }}</h2>
    <p>{{ t('rankingDetail.leaveCollectionHint') }}</p>
    <button class="mm-button" type="button" :disabled="busy" @click="ask">
      {{ t('rankingDetail.leaveCollection') }}
    </button>
    <p v-if="feedback" role="alert">{{ t('rankingDetail.' + feedback) }}</p>
    <BaseConfirmDialog ref="dialog" @ok="leave" />
  </section>
</template>
<style scoped>
.mm-leave-collection {
  border: 1px solid var(--mm-border);
  border-radius: 18px;
  background: var(--mm-surface);
  padding: 24px;
}
.mm-leave-collection h2 {
  margin: 0 0 8px;
}
.mm-leave-collection p {
  color: var(--mm-muted);
  line-height: 1.6;
}
.mm-leave-collection button {
  color: var(--mm-danger-text);
}
</style>
