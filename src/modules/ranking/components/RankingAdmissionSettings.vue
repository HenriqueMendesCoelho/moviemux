<script setup lang="ts">
import AccountAvatar from '~/core/components/AccountAvatar.vue';
import AccountIdentityBadges from '~/modules/progression/components/AccountIdentityBadges.vue';
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import BaseConfirmDialog from '~/core/components/BaseConfirmDialog.vue';
import { useUserStore } from '~/core/stores/UserStore';
import service, {
  type Admission,
  type AdmissionSettings,
  type WaitlistRequest,
} from '../services/RankingAdmissionService';
const props = defineProps<{ rankingId: string; blockWrite?: boolean }>();
const emit = defineEmits<{
  updated: [value: AdmissionSettings];
  changed: [];
  scopeLost: [status: number];
  interaction: [state: 'idle' | 'draft' | 'pending' | 'uncertain'];
}>();
const { t, locale } = useI18n();
const user = useUserStore();
const current = ref<AdmissionSettings | null>(null);
const requests = ref<WaitlistRequest[]>([]);
const writable = ref(false);
const loading = ref(false);
const pending = ref(false);
const uncertain = ref(false);
const notice = ref('');
const dialog = ref<InstanceType<typeof BaseConfirmDialog>>();
const dialogKey = ref(0);
type Intent =
  { admission: Admission } | { request: WaitlistRequest; decision: 'approve' | 'reject' };
const intent = ref<Intent>();
let epoch = 0;
let mounted = false;
let controller: AbortController | undefined;
const modes = ['INVITATION', 'APPROVAL', 'OPEN'] as const;
const interaction = computed(() =>
  pending.value ? 'pending' : uncertain.value ? 'uncertain' : intent.value ? 'draft' : 'idle',
);
watch(interaction, (state) => emit('interaction', state), { flush: 'sync' });
function reset() {
  epoch++;
  controller?.abort();
  current.value = null;
  requests.value = [];
  writable.value = false;
  loading.value = pending.value = uncertain.value = false;
  notice.value = '';
  intent.value = undefined;
  dialogKey.value++;
}
function lost(error: unknown) {
  const status = (error as { response?: { status?: number } })?.response?.status;
  if (status === 401 || status === 403 || status === 404) {
    const had = writable.value || current.value !== null;
    reset();
    if (had || status === 401) emit('scopeLost', status);
    return true;
  }
  return false;
}
async function load(reconcile = false, afterWrite = false) {
  if (!user.user.isLoged || loading.value || (!afterWrite && pending.value) || intent.value) return;
  const started = epoch;
  controller?.abort();
  const req = new AbortController();
  controller = req;
  loading.value = true;
  writable.value = false;
  requests.value = [];
  try {
    const settings = await service.settings(props.rankingId, req.signal);
    if (started !== epoch || req.signal.aborted) return;
    current.value = settings;
    // Waitlist is an independent protected projection; never reveal stale names after failure.
    const rows = await service.waitlist(props.rankingId, req.signal);
    if (started !== epoch || req.signal.aborted) return;
    requests.value = rows;
    writable.value = true;
    uncertain.value = false;
    if (reconcile) {
      notice.value = 'admissionReconciled';
      emit('changed');
    }
    emit('updated', settings);
  } catch (error) {
    if (started !== epoch || req.signal.aborted) return;
    if (!lost(error)) {
      current.value = null;
      if (afterWrite) uncertain.value = true;
      notice.value = reconcile || afterWrite ? 'admissionUnknown' : 'admissionUnavailable';
    }
  } finally {
    if (started === epoch && !req.signal.aborted) loading.value = false;
  }
}
watch(
  [() => props.rankingId, () => user.user.generation, () => user.user.isLoged],
  () => {
    reset();
    if (mounted) void load();
  },
  { flush: 'sync' },
);
onMounted(() => {
  mounted = true;
  void load();
});
onBeforeUnmount(() => {
  mounted = false;
  reset();
});
function permitted() {
  return Boolean(
    current.value &&
    writable.value &&
    user.user.isLoged &&
    !props.blockWrite &&
    !loading.value &&
    !pending.value &&
    !uncertain.value,
  );
}
function ask(next: Intent) {
  if (!permitted() || intent.value || !dialog.value) return;
  if ('admission' in next && next.admission === current.value?.admission) return;
  if ('request' in next && next.decision === 'approve' && current.value?.admission !== 'APPROVAL')
    return;
  intent.value = next;
  notice.value = '';
  const policy = 'admission' in next;
  const action = policy
    ? 'admissionChange'
    : next.decision === 'approve'
      ? 'admissionApprove'
      : 'admissionReject';
  void dialog.value.show({
    title: () => t(`rankingDetail.${action}Title`),
    message: () =>
      !intent.value
        ? ''
        : policy
          ? t('rankingDetail.admissionChangeHint', {
              mode: t('rankings.admission.' + next.admission),
              count: current.value?.pending_count ?? 0,
            })
          : t(`rankingDetail.${action}Hint`, {
              name: next.request.display_name ?? t('rankingDetail.admissionAnonymous'),
            }),
    ok: () => t(`rankingDetail.${action}Confirm`),
    focus: 'cancel',
    persistent: false,
  });
}
function cancel() {
  intent.value = undefined;
}
async function commit() {
  const next = intent.value;
  if (!next || !permitted()) {
    cancel();
    return;
  }
  const started = epoch;
  pending.value = true;
  cancel();
  try {
    if ('admission' in next) {
      const saved = await service.save(props.rankingId, next.admission);
      if (started !== epoch) return;
      current.value = saved;
      emit('updated', saved);
      emit('changed');
    } else {
      await service.decide(props.rankingId, next.request.request_id, next.decision);
      if (started !== epoch) return;
    }
    notice.value = 'admissionSaved';
    await load(false, true);
  } catch (error) {
    if (started !== epoch) return;
    if (lost(error)) return;
    uncertain.value = true;
    if ('admission' in next) emit('changed');
    notice.value = 'admissionUnknown';
    current.value = null;
    writable.value = false;
    requests.value = [];
  } finally {
    if (started === epoch) pending.value = false;
  }
}
function date(value: string) {
  return new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(value),
  );
}
</script>

<template>
  <section class="mm-admission-settings" :aria-busy="loading || pending">
    <h2>{{ t('rankingDetail.admissionTitle') }}</h2>
    <p>{{ t('rankingDetail.admissionIntro') }}</p>
    <p v-if="loading" role="status">{{ t('rankingDetail.loading') }}</p>
    <template v-if="current && writable">
      <div class="mm-admission-danger">
        <h3>{{ t('rankingDetail.admissionPolicy') }}</h3>
        <p>
          {{
            t('rankingDetail.admissionCurrent', {
              mode: t('rankings.admission.' + current.admission),
            })
          }}
        </p>
        <div class="mm-admission-actions">
          <button
            v-for="mode in modes.filter((mode) => mode !== current?.admission)"
            :key="mode"
            type="button"
            class="mm-button"
            :disabled="blockWrite || pending || Boolean(intent)"
            @click="ask({ admission: mode })"
          >
            {{ t('rankings.admission.' + mode) }}
          </button>
        </div>
      </div>
      <div class="mm-admission-requests">
        <h3>{{ t('rankingDetail.admissionRequests', { count: current.pending_count }) }}</h3>
        <p v-if="current.admission !== 'APPROVAL' && requests.length">
          {{ t('rankingDetail.admissionPaused') }}
        </p>
        <p v-if="!requests.length">{{ t('rankingDetail.admissionEmpty') }}</p>
        <ul v-else>
          <li v-for="request in requests" :key="request.request_id">
            <div>
              <strong
                ><AccountAvatar
                  v-if="request.display_name"
                  class="mm-inline-avatar"
                  :name="request.display_name"
                  :avatar-url="request.avatar_url" />
                {{ request.display_name ?? t('rankingDetail.admissionAnonymous') }}
                <AccountIdentityBadges
                  v-if="request.display_name"
                  :badge="request.progression_badge" /></strong
              ><time :datetime="request.requested_at">{{ date(request.requested_at) }}</time>
            </div>
            <div class="mm-admission-actions">
              <button
                v-if="current.admission === 'APPROVAL'"
                type="button"
                class="mm-button mm-button-primary"
                :disabled="blockWrite || pending || Boolean(intent)"
                @click="ask({ request, decision: 'approve' })"
              >
                {{ t('rankingDetail.admissionApproveConfirm') }}
              </button>
              <button
                type="button"
                class="mm-button"
                :disabled="blockWrite || pending || Boolean(intent)"
                @click="ask({ request, decision: 'reject' })"
              >
                {{ t('rankingDetail.admissionRejectConfirm') }}
              </button>
            </div>
          </li>
        </ul>
      </div>
    </template>
    <p v-if="notice" role="status">{{ t('rankingDetail.' + notice) }}</p>
    <button
      v-if="!loading && !pending"
      :disabled="Boolean(intent)"
      type="button"
      class="mm-button"
      @click="load(uncertain)"
    >
      {{ t('rankingDetail.admissionRefresh') }}
    </button>
    <BaseConfirmDialog :key="dialogKey" ref="dialog" @ok="commit" @cancel="cancel" />
  </section>
</template>

<style scoped>
.mm-admission-settings {
  display: grid;
  gap: 16px;
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--mm-border);
  border-radius: var(--mm-radius, 16px);
  background: var(--mm-glass, var(--mm-surface));
}
.mm-admission-settings h2,
.mm-admission-settings h3,
.mm-admission-settings p {
  margin: 0;
}
.mm-admission-settings h3 {
  font-size: 1rem;
}
.mm-admission-danger,
.mm-admission-requests {
  display: grid;
  gap: 12px;
  padding: 14px;
  border: 1px solid var(--mm-border);
  border-radius: 12px;
}
.mm-admission-danger {
  background: var(--mm-tint, var(--mm-surface));
}
.mm-admission-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.mm-admission-requests ul {
  display: grid;
  gap: 8px;
  list-style: none;
  padding: 0;
  margin: 0;
}
.mm-admission-requests li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-top: 1px solid var(--mm-border);
  padding-block: 12px;
  flex-wrap: wrap;
  overflow-wrap: anywhere;
}
.mm-admission-requests time {
  display: block;
  color: var(--mm-muted);
  font-size: 0.8rem;
  margin-top: 4px;
}
@media (max-width: 520px) {
  .mm-admission-actions {
    width: 100%;
  }
  .mm-admission-actions button {
    flex: 1;
  }
}
.mm-inline-avatar {
  width: 28px;
  height: 28px;
  vertical-align: middle;
  font-size: 0.7rem;
  margin-inline-end: 4px;
}
</style>
