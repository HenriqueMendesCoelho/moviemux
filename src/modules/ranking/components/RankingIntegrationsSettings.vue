<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import BaseConfirmDialog from '~/core/components/BaseConfirmDialog.vue';
import service from '../services/RankingIntegrationsService';

const props = defineProps<{ rankingId: string }>();
const { t } = useI18n();
const user = useUserStore();
const owner = ref(false);
const current = ref<boolean | null>(null);
const diagnostic = ref<Awaited<ReturnType<typeof service.diagnostics>>>();
const diagnosing = ref(false),
  diagnosticError = ref(false);
let diagnosticRequest: AbortController | undefined;
async function diagnose() {
  if (!owner.value || diagnosing.value || writing.value) return;
  const start = epoch;
  diagnosticRequest?.abort();
  const req = new AbortController();
  diagnosticRequest = req;
  diagnosing.value = true;
  diagnosticError.value = false;
  try {
    const value = await service.diagnostics(props.rankingId, req.signal);
    if (start === epoch && !req.signal.aborted) diagnostic.value = value;
  } catch (error) {
    if (start === epoch && !req.signal.aborted) {
      if ([401, 403, 404].includes(status(error) ?? 0)) clear();
      else diagnosticError.value = true;
    }
  } finally {
    if (start === epoch && !req.signal.aborted) diagnosing.value = false;
  }
}

const open = ref(false);
const webhook = ref('');
const writing = ref(false);
const checking = ref(false);
const notice = ref('');
const uncertain = ref(false);
const dialog = ref<InstanceType<typeof BaseConfirmDialog>>();
let epoch = 0;
let mounted = false;
let request: AbortController | undefined;

function clear() {
  epoch++;
  request?.abort();
  diagnosticRequest?.abort();
  diagnostic.value = undefined;
  diagnosing.value = false;
  diagnosticError.value = false;
  webhook.value = '';
  owner.value = false;
  current.value = null;
  open.value = false;
  writing.value = false;
  checking.value = false;
  uncertain.value = false;
  notice.value = '';
}
function status(error: unknown): number | undefined {
  return (error as { response?: { status?: number } })?.response?.status;
}
async function read() {
  if (!user.user.isLoged || writing.value || checking.value) return;
  const started = epoch;
  request?.abort();
  request = new AbortController();
  checking.value = true;
  try {
    const value = await service.list(props.rankingId, request.signal);
    if (started !== epoch) return;
    owner.value = true;
    current.value = value;
    if (uncertain.value) notice.value = 'checked';
    uncertain.value = false;
  } catch (error) {
    if (started !== epoch) return;
    if ([401, 403, 404].includes(status(error) ?? 0)) clear();
    else if (owner.value) notice.value = 'readFailed';
  } finally {
    if (started === epoch) checking.value = false;
  }
}
watch(
  [() => props.rankingId, () => user.user.generation, () => user.user.isLoged],
  () => {
    clear();
    if (mounted) void read();
  },
  { flush: 'sync' },
);
watch(open, (value) => {
  if (!value) webhook.value = '';
});
onMounted(() => {
  mounted = true;
  void read();
});
onBeforeUnmount(() => {
  mounted = false;
  clear();
});
async function save(disconnect = false) {
  if (!owner.value || !user.user.isLoged || writing.value || checking.value || uncertain.value)
    return;
  if (
    !disconnect &&
    !/^https:\/\/discord\.com\/api\/webhooks\/[0-9]{17,20}\/[A-Za-z0-9_-]{20,200}$/.test(
      webhook.value,
    )
  ) {
    notice.value = 'invalid';
    return;
  }
  const started = epoch;
  const target = props.rankingId;
  const credential = webhook.value;
  webhook.value = '';
  notice.value = '';
  writing.value = true;
  try {
    const result = disconnect
      ? await service.disconnect(target)
      : await service.configure(target, credential);
    if (started !== epoch) return;
    current.value = result;
    diagnostic.value = undefined;
    notice.value = disconnect ? 'disconnectedNotice' : 'saved';
  } catch (error) {
    if (started !== epoch) return;
    const code = status(error);
    if ([401, 403, 404].includes(code ?? 0)) clear();
    else if (code === 400) notice.value = 'invalid';
    else if (code === 409) notice.value = 'archived';
    else if (code === 503) notice.value = 'unavailable';
    else {
      uncertain.value = true;
      current.value = null;
      notice.value = 'unknown';
    }
  } finally {
    if (started === epoch) writing.value = false;
  }
}
function confirmDisconnect() {
  if (!dialog.value || !current.value || writing.value || checking.value) return;
  void dialog.value.show({
    title: () => t('rankingIntegrations.disconnect'),
    message: () => t('rankingIntegrations.disconnectHint'),
    ok: () => t('rankingIntegrations.disconnect'),
    focus: 'cancel',
    persistent: false,
  });
}
</script>
<template>
  <section v-if="owner" class="mm-integrations-settings" :aria-busy="writing || checking">
    <button
      type="button"
      class="mm-button mm-integrations-tab"
      :aria-expanded="open"
      @click="open = !open"
    >
      {{ t('rankingIntegrations.title') }}
    </button>
    <div v-if="open" class="mm-integrations-panel">
      <h2>Discord</h2>
      <p>{{ t('rankingIntegrations.hint') }}</p>
      <p v-if="current !== null" role="status">
        {{ t(current ? 'rankingIntegrations.connected' : 'rankingIntegrations.disconnected') }}
      </p>
      <form v-if="current !== null" @submit.prevent="save()">
        <label for="collection-discord-webhook">{{ t('rankingIntegrations.webhook') }}</label>
        <input
          id="collection-discord-webhook"
          v-model="webhook"
          type="password"
          autocomplete="new-password"
          maxlength="300"
          inputmode="url"
          spellcheck="false"
          :disabled="writing || checking || uncertain"
        />
        <button
          type="submit"
          class="mm-button mm-button-primary"
          :disabled="writing || checking || uncertain || !webhook"
        >
          {{ t(current ? 'rankingIntegrations.replace' : 'rankingIntegrations.connect') }}
        </button>
        <button
          v-if="current"
          type="button"
          class="mm-button"
          :disabled="writing || checking"
          @click="confirmDisconnect"
        >
          {{ t('rankingIntegrations.disconnect') }}
        </button>
      </form>
      <p
        v-if="notice"
        :role="['saved', 'disconnectedNotice', 'checked'].includes(notice) ? 'status' : 'alert'"
      >
        {{ t(`rankingIntegrations.${notice}`) }}
      </p>
      <button
        v-if="uncertain || notice === 'readFailed'"
        type="button"
        class="mm-button"
        :disabled="checking || writing"
        @click="read"
      >
        {{ t('rankingIntegrations.check') }}
      </button>
      <section class="mm-diagnostics">
        <h3>{{ t('rankingIntegrations.diagnostics') }}</h3>
        <p>{{ t('rankingIntegrations.diagnosticsHelp') }}</p>
        <button class="mm-button" :disabled="diagnosing || writing" @click="diagnose">
          {{ t('rankingIntegrations.checkDiagnostics') }}
        </button>
        <p v-if="diagnosticError" role="alert">{{ t('rankingIntegrations.readFailed') }}</p>
        <dl v-if="diagnostic" class="mm-diagnostic-results">
          <div>
            <dt>{{ t('rankingIntegrations.dispatch') }}</dt>
            <dd>
              {{
                t(
                  diagnostic.dispatch_enabled
                    ? 'rankingIntegrations.enabled'
                    : 'rankingIntegrations.disabled',
                )
              }}
            </dd>
          </div>
          <div>
            <dt>{{ t('rankingIntegrations.pending') }}</dt>
            <dd>{{ diagnostic.pending_count }}</dd>
          </div>
          <div>
            <dt>{{ t('rankingIntegrations.reserved') }}</dt>
            <dd>{{ diagnostic.reserved_count }}</dd>
          </div>
          <div>
            <dt>{{ t('rankingIntegrations.exhausted') }}</dt>
            <dd>{{ diagnostic.exhausted_count }}</dd>
          </div>
        </dl>
      </section>
      <BaseConfirmDialog ref="dialog" :key="epoch" @ok="save(true)" />
    </div>
  </section>
</template>
<style scoped>
.mm-diagnostics {
  margin-top: 24px;
  padding-top: 18px;
  border-top: 1px solid var(--mm-border);
}
.mm-diagnostic-results {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
}
.mm-diagnostic-results div {
  padding: 12px;
  background: var(--mm-raised);
  border-radius: 10px;
}
.mm-diagnostic-results dt {
  font-size: 0.8rem;
  color: var(--mm-muted);
}
.mm-diagnostic-results dd {
  font-weight: 700;
  margin: 8px 0 0;
}
.mm-integrations-settings {
  min-width: 0;
  padding: 16px;
  border: 1px solid var(--mm-border);
  border-radius: 16px;
  background: var(--mm-surface);
}
.mm-integrations-tab {
  width: 100%;
  text-align: left;
}
.mm-integrations-panel {
  margin-top: 16px;
  overflow-wrap: anywhere;
}
.mm-integrations-panel form {
  display: grid;
  gap: 12px;
}
.mm-integrations-panel input {
  width: 100%;
  min-width: 0;
  background: var(--mm-surface);
  color: var(--mm-text);
  border: 1px solid var(--mm-border);
  padding: 12px;
  border-radius: 10px;
}
</style>
