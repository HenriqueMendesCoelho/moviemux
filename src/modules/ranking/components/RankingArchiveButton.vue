<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useUserStore } from '~/core/stores/UserStore';
import BaseConfirmDialog from '~/core/components/BaseConfirmDialog.vue';
import api from '~/core/http';
import { rankingIdPattern } from '../services/RankingService';
const props = defineProps<{ rankingId: string; allowed: boolean; blockWrite: boolean }>();
const emit = defineEmits<{ pending: [value: boolean] }>();
const { t } = useI18n();
const router = useRouter(),
  user = useUserStore();
const dialog = ref<InstanceType<typeof BaseConfirmDialog>>();
const busy = ref(false),
  error = ref(false);
let generation = 0;
function reset() {
  generation++;
  busy.value = false;
  error.value = false;
  emit('pending', false);
}
watch([() => props.rankingId, () => user.user.generation, () => user.user.isLoged], reset, {
  flush: 'sync',
});
onBeforeUnmount(reset);
function ask() {
  if (!props.allowed || props.blockWrite || busy.value) return;
  void dialog.value?.show({
    title: () => t('rankingDetail.archiveCollection'),
    message: () => t('rankingDetail.archiveWarning'),
    ok: () => t('rankingDetail.archiveCollection'),
    cancel: () => t('rankings.stay'),
    focus: 'cancel',
  });
}
async function archive() {
  if (
    !props.allowed ||
    props.blockWrite ||
    busy.value ||
    error.value ||
    !rankingIdPattern.test(props.rankingId)
  )
    return;
  const scope = generation;
  busy.value = true;
  emit('pending', true);
  try {
    const result = await api.post('/movies/collections/' + props.rankingId + '/settings/archive', {
      confirm: true,
    });
    if (scope !== generation) return;
    if (
      result.status !== 200 ||
      typeof result.data?.archived_at !== 'string' ||
      !Number.isFinite(Date.parse(result.data.archived_at))
    )
      throw new Error('Unconfirmed archive');
    busy.value = false;
    emit('pending', false);
    await router.push('/movies/collections');
  } catch {
    if (scope === generation) error.value = true;
  } finally {
    if (scope === generation) {
      busy.value = false;
      emit('pending', false);
    }
  }
}
</script>
<template>
  <section v-if="allowed" class="mm-archive-zone">
    <h2>{{ t('rankingDetail.dangerZone') }}</h2>
    <p>{{ t('rankingDetail.archiveWarning') }}</p>
    <button class="mm-button" type="button" :disabled="blockWrite || busy || error" @click="ask">
      {{ t('rankingDetail.archiveCollection') }}
    </button>
    <p v-if="error" role="alert">{{ t('rankingDetail.archiveUncertain') }}</p>
    <BaseConfirmDialog ref="dialog" @ok="archive" />
  </section>
</template>
<style scoped>
.mm-archive-zone {
  border: 1px solid var(--mm-danger-text);
  border-radius: 16px;
  padding: 24px;
  margin: 16px 0;
  background: var(--mm-surface);
}
.mm-archive-zone h2 {
  margin-top: 0;
}
.mm-archive-zone p {
  color: var(--mm-muted);
  line-height: 1.6;
}
.mm-archive-zone button {
  color: var(--mm-danger-text);
}
</style>
