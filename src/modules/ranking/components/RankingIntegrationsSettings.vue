<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import BaseConfirmDialog from '~/core/components/BaseConfirmDialog.vue';
import CollectionDiscordBackfillButton from './CollectionDiscordBackfillButton.vue';
import service from '../services/RankingIntegrationsService';
import {
  discordPresentation,
  type DiscordPresentation,
} from '../utils/discordPresentationContract';

const props = withDefaults(defineProps<{ rankingId: string; active?: boolean }>(), {
  active: true,
});
const emit = defineEmits<{ pending: [value: boolean] }>();
const { t } = useI18n();
const user = useUserStore();
const owner = ref(false);
const current = ref<boolean | null>(null);
const diagnostic = ref<Awaited<ReturnType<typeof service.diagnostics>>>();
const diagnosing = ref(false),
  diagnosticError = ref(false);
let diagnosticRequest: AbortController | undefined;
async function diagnose() {
  if (
    !props.active ||
    !owner.value ||
    diagnosing.value ||
    presentationWriting.value ||
    writing.value ||
    checking.value ||
    confirming.value
  )
    return;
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
      if ([401, 403, 404].includes(status(error) ?? 0)) deny();
      else diagnosticError.value = true;
    }
  } finally {
    if (start === epoch && !req.signal.aborted) diagnosing.value = false;
  }
}

const webhook = ref('');
const writing = ref(false);
const confirming = ref(false);
const denied = ref(false);
const historyPending = ref(false);
const presentation = ref<DiscordPresentation | null>(null);
const roleId = ref('');
const botName = ref('');
const presentationChecking = ref(false);
const presentationWriting = ref(false);
const presentationNotice = ref('');
let presentationRequest: AbortController | undefined;
const presentationBusy = computed(() => presentationChecking.value || presentationWriting.value);
const presentationDraft = computed<DiscordPresentation | null>(() => {
  try {
    return discordPresentation({
      role_id: roleId.value.trim() || null,
      bot_name: botName.value.trim() || null,
    });
  } catch {
    return null;
  }
});
const presentationDirty = computed(
  () =>
    !!presentation.value &&
    (roleId.value !== (presentation.value.role_id ?? '') ||
      botName.value !== (presentation.value.bot_name ?? '')),
);
const pending = computed(
  () => writing.value || confirming.value || historyPending.value || presentationWriting.value,
);
watch(pending, (value) => emit('pending', value), { flush: 'sync' });
const checking = ref(false);
const notice = ref('');
const uncertain = ref(false);
const dialog = ref<InstanceType<typeof BaseConfirmDialog>>();
let epoch = 0;
let mounted = false;
let request: AbortController | undefined;

function clearPresentation() {
  presentationRequest?.abort();
  presentationRequest = undefined;
  presentation.value = null;
  roleId.value = '';
  botName.value = '';
  presentationChecking.value = false;
  presentationWriting.value = false;
  presentationNotice.value = '';
}
function applyPresentation(value: DiscordPresentation) {
  presentation.value = value;
  roleId.value = value.role_id ?? '';
  botName.value = value.bot_name ?? '';
}
async function readPresentation() {
  if (!props.active || !owner.value || current.value !== true || presentationBusy.value) return;
  const started = epoch;
  presentationRequest?.abort();
  const req = new AbortController();
  presentationRequest = req;
  presentationChecking.value = true;
  presentationNotice.value = '';
  try {
    const result = await service.presentation(props.rankingId, req.signal);
    if (started === epoch && !req.signal.aborted) applyPresentation(result);
  } catch (error) {
    if (started === epoch && !req.signal.aborted) {
      if ([401, 403, 404].includes(status(error) ?? 0)) deny();
      else {
        clearPresentation();
        presentationNotice.value = 'readFailed';
      }
    }
  } finally {
    if (started === epoch && !req.signal.aborted) presentationChecking.value = false;
  }
}
async function savePresentation() {
  const input = presentationDraft.value;
  if (
    !props.active ||
    !owner.value ||
    !user.user.isLoged ||
    current.value !== true ||
    !presentation.value ||
    !presentationDirty.value ||
    presentationBusy.value ||
    writing.value ||
    checking.value ||
    confirming.value ||
    historyPending.value ||
    uncertain.value
  )
    return;
  if (!input) {
    presentationNotice.value = 'invalid';
    return;
  }
  const started = epoch;
  const target = props.rankingId;
  presentationWriting.value = true;
  presentationNotice.value = '';
  try {
    const value = await service.savePresentation(target, input);
    if (started !== epoch) return;
    applyPresentation(value);
    presentationNotice.value = 'saved';
  } catch (error) {
    if (started !== epoch) return;
    const code = status(error);
    if ([401, 403, 404].includes(code ?? 0)) deny();
    else if (code === 400) presentationNotice.value = 'invalid';
    else {
      // Do not suggest a retry after an ambiguous mutation or a removed integration.
      presentation.value = null;
      roleId.value = '';
      botName.value = '';
      presentationNotice.value = 'unknown';
    }
  } finally {
    if (started === epoch) presentationWriting.value = false;
  }
}

function clear() {
  epoch++;
  request?.abort();
  diagnosticRequest?.abort();
  clearPresentation();
  diagnostic.value = undefined;
  diagnosing.value = false;
  diagnosticError.value = false;
  webhook.value = '';
  owner.value = false;
  current.value = null;
  denied.value = false;
  confirming.value = false;
  writing.value = false;
  historyPending.value = false;
  checking.value = false;
  uncertain.value = false;
  notice.value = '';
}
function deny() {
  clear();
  denied.value = true;
}
function suspend() {
  // The settings navigation guards pending writes; ordinary tab switches must
  // not retain an unsent credential or a stale read/diagnostic on screen.
  epoch++;
  request?.abort();
  diagnosticRequest?.abort();
  clearPresentation();
  webhook.value = '';
  diagnostic.value = undefined;
  diagnosing.value = false;
  diagnosticError.value = false;
  checking.value = false;
  owner.value = false;
  current.value = null;
  denied.value = false;
  if (!uncertain.value) notice.value = '';
}
function status(error: unknown): number | undefined {
  return (error as { response?: { status?: number } })?.response?.status;
}
async function read() {
  if (
    !props.active ||
    !user.user.isLoged ||
    writing.value ||
    checking.value ||
    confirming.value ||
    presentationWriting.value
  )
    return;
  const started = epoch;
  request?.abort();
  request = new AbortController();
  checking.value = true;
  denied.value = false;
  try {
    const value = await service.list(props.rankingId, request.signal);
    if (started !== epoch) return;
    owner.value = true;
    current.value = value;
    clearPresentation();
    if (value) void readPresentation();
    if (uncertain.value) notice.value = 'checked';
    else if (notice.value === 'readFailed') notice.value = '';
    uncertain.value = false;
  } catch (error) {
    if (started !== epoch) return;
    if ([401, 403, 404].includes(status(error) ?? 0)) deny();
    else {
      owner.value = false;
      current.value = null;
      notice.value = 'readFailed';
    }
  } finally {
    if (started === epoch) checking.value = false;
  }
}
watch(
  [() => props.rankingId, () => user.user.generation, () => user.user.isLoged],
  () => {
    clear();
    if (mounted && props.active) void read();
  },
  { flush: 'sync' },
);
watch(
  () => props.active,
  (value) => {
    if (value) {
      if (mounted) void read();
    } else if (!pending.value) suspend();
  },
  { flush: 'sync' },
);
onMounted(() => {
  mounted = true;
  if (props.active) void read();
});
onBeforeUnmount(() => {
  mounted = false;
  clear();
});
async function save(disconnect = false) {
  if (
    !props.active ||
    !owner.value ||
    !user.user.isLoged ||
    writing.value ||
    checking.value ||
    uncertain.value ||
    presentationBusy.value ||
    (!disconnect && confirming.value)
  )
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
    clearPresentation();
    if (result) void readPresentation();
    diagnostic.value = undefined;
    notice.value = disconnect ? 'disconnectedNotice' : 'saved';
  } catch (error) {
    if (started !== epoch) return;
    const code = status(error);
    if ([401, 403, 404].includes(code ?? 0)) deny();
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
  if (
    !props.active ||
    !dialog.value ||
    !current.value ||
    writing.value ||
    checking.value ||
    presentationBusy.value ||
    confirming.value
  )
    return;
  confirming.value = true;
  void dialog.value.show({
    title: () => t('rankingIntegrations.disconnect'),
    message: () => t('rankingIntegrations.disconnectHint'),
    ok: () => t('rankingIntegrations.disconnect'),
    focus: 'cancel',
    persistent: false,
  });
}
function confirmedDisconnect() {
  // Keep the pending guard set continuously through confirmation -> mutation.
  void save(true);
  confirming.value = false;
}
</script>
<template>
  <section
    v-if="active && user.user.isLoged"
    class="mm-integrations-settings"
    :aria-busy="writing || checking || presentationBusy"
  >
    <header class="mm-integration-heading">
      <div class="mm-integration-brand">
        <div class="mm-provider-icon" aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            width="25"
            height="25"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <rect x="3" y="4" width="18" height="14" rx="4" />
            <path d="m7 18-2 3v-3m4-7h.01m6 0h.01m-6 3c2 1 4 1 6 0" />
          </svg>
        </div>
        <h2>Discord</h2>
      </div>
      <span
        v-if="owner && current !== null"
        class="mm-integration-status"
        :class="{ 'mm-integration-status-connected': current }"
        role="status"
      >
        <span aria-hidden="true" />
        {{ t(current ? 'rankingIntegrations.connected' : 'rankingIntegrations.disconnected') }}
      </span>
    </header>
    <p v-if="checking && !owner" role="status" class="mm-integration-help">
      {{ t('rankingIntegrations.checking') }}
    </p>
    <p v-if="denied" role="alert" class="mm-integration-help">
      {{ t('rankingIntegrations.notAuthorized') }}
    </p>
    <template v-if="owner">
      <p class="mm-integration-help">{{ t('rankingIntegrations.hint') }}</p>
      <form v-if="current !== null" class="mm-integration-form" @submit.prevent="save()">
        <div class="mm-integration-field">
          <label for="collection-discord-webhook">{{ t('rankingIntegrations.webhook') }}</label>
          <input
            id="collection-discord-webhook"
            v-model="webhook"
            class="mm-input"
            type="password"
            autocomplete="new-password"
            maxlength="300"
            inputmode="url"
            spellcheck="false"
            :disabled="writing || checking || uncertain || confirming || presentationBusy"
          />
        </div>
        <div class="mm-integration-actions">
          <button
            type="submit"
            class="mm-button mm-button-primary"
            :disabled="
              writing || checking || uncertain || confirming || presentationBusy || !webhook
            "
          >
            {{ t(current ? 'rankingIntegrations.replace' : 'rankingIntegrations.connect') }}
          </button>
          <button
            v-if="current"
            type="button"
            class="mm-button mm-integration-disconnect"
            :disabled="writing || checking || uncertain || confirming || presentationBusy"
            @click="confirmDisconnect"
          >
            {{ t('rankingIntegrations.disconnect') }}
          </button>
        </div>
      </form>
    </template>
    <div v-if="notice" class="mm-integration-feedback">
      <p :role="['saved', 'disconnectedNotice', 'checked'].includes(notice) ? 'status' : 'alert'">
        {{ t(`rankingIntegrations.${notice}`) }}
      </p>
      <button
        v-if="uncertain || notice === 'readFailed'"
        type="button"
        class="mm-button"
        :disabled="checking || writing || confirming"
        @click="read"
      >
        {{ t('rankingIntegrations.check') }}
      </button>
    </div>
    <section v-if="owner && current === true" class="mm-diagnostics mm-discord-presentation">
      <div class="mm-diagnostics-heading">
        <div>
          <h3>{{ t('rankingIntegrations.presentation.title') }}</h3>
          <p class="mm-integration-help">{{ t('rankingIntegrations.presentation.hint') }}</p>
        </div>
      </div>
      <p v-if="presentationChecking" class="mm-integration-help" role="status">
        {{ t('rankingIntegrations.presentation.loading') }}
      </p>
      <form v-if="presentation" class="mm-presentation-form" @submit.prevent="savePresentation">
        <div class="mm-presentation-fields">
          <div class="mm-integration-field">
            <label for="collection-discord-name">{{
              t('rankingIntegrations.presentation.botName')
            }}</label>
            <input
              id="collection-discord-name"
              v-model="botName"
              type="text"
              autocomplete="off"
              class="mm-input"
              maxlength="160"
              aria-describedby="collection-discord-name-help"
              :placeholder="t('rankingIntegrations.presentation.botPlaceholder')"
              :disabled="presentationBusy || writing || checking || confirming || historyPending"
            />
            <p id="collection-discord-name-help" class="mm-integration-help mm-field-help">
              {{ t('rankingIntegrations.presentation.botHelp') }}
            </p>
          </div>
          <div class="mm-integration-field">
            <label for="collection-discord-role">{{
              t('rankingIntegrations.presentation.roleId')
            }}</label>
            <input
              id="collection-discord-role"
              v-model="roleId"
              type="text"
              inputmode="numeric"
              autocomplete="off"
              spellcheck="false"
              class="mm-input"
              maxlength="20"
              aria-describedby="collection-discord-role-help"
              :placeholder="t('rankingIntegrations.presentation.rolePlaceholder')"
              :disabled="presentationBusy || writing || checking || confirming || historyPending"
            />
            <p id="collection-discord-role-help" class="mm-integration-help mm-field-help">
              {{ t('rankingIntegrations.presentation.roleHelp') }}
            </p>
          </div>
        </div>
        <div class="mm-integration-actions">
          <button
            type="submit"
            class="mm-button mm-button-primary"
            :disabled="
              !presentationDirty ||
              !presentationDraft ||
              presentationBusy ||
              writing ||
              checking ||
              confirming ||
              historyPending
            "
          >
            {{ t('rankingIntegrations.presentation.save') }}
          </button>
          <button
            type="button"
            class="mm-button"
            :disabled="
              (!roleId && !botName) ||
              presentationBusy ||
              writing ||
              checking ||
              confirming ||
              historyPending
            "
            @click="
              roleId = '';
              botName = '';
            "
          >
            {{ t('rankingIntegrations.presentation.clear') }}
          </button>
        </div>
        <p v-if="!presentationDraft" class="mm-presentation-validation" role="alert">
          {{ t('rankingIntegrations.presentation.invalid') }}
        </p>
      </form>
      <div v-if="presentationNotice" class="mm-integration-feedback">
        <p :role="presentationNotice === 'saved' ? 'status' : 'alert'">
          {{ t(`rankingIntegrations.presentation.${presentationNotice}`) }}
        </p>
        <button
          v-if="!presentation && !presentationChecking"
          type="button"
          class="mm-button"
          :disabled="presentationBusy || checking || writing || confirming || historyPending"
          @click="readPresentation"
        >
          {{ t('rankingIntegrations.presentation.reload') }}
        </button>
      </div>
    </section>
    <section v-if="owner && current === true" class="mm-diagnostics">
      <div class="mm-diagnostics-heading">
        <div>
          <h3>{{ t('rankingIntegrations.history.settingsTitle') }}</h3>
          <p class="mm-integration-help">{{ t('rankingIntegrations.history.settingsHelp') }}</p>
        </div>
        <CollectionDiscordBackfillButton
          :ranking-id="rankingId"
          :disabled="writing || checking || confirming || uncertain || presentationBusy"
          @pending="historyPending = $event"
        />
      </div>
    </section>
    <section v-if="owner" class="mm-diagnostics">
      <div class="mm-diagnostics-heading">
        <div>
          <h3>{{ t('rankingIntegrations.diagnostics') }}</h3>
          <p class="mm-integration-help">{{ t('rankingIntegrations.diagnosticsHelp') }}</p>
        </div>
        <button
          type="button"
          class="mm-button"
          :disabled="diagnosing || writing || confirming || checking || presentationWriting"
          @click="diagnose"
        >
          {{ t('rankingIntegrations.checkDiagnostics') }}
        </button>
      </div>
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
    <BaseConfirmDialog
      v-if="owner"
      ref="dialog"
      :key="epoch"
      @ok="confirmedDisconnect"
      @cancel="confirming = false"
    />
  </section>
</template>
<style scoped>
.mm-integrations-settings {
  min-width: 0;
  overflow-wrap: anywhere;
  display: grid;
  gap: 18px;
  padding: clamp(1rem, 3vw, 1.65rem);
  border: 1px solid var(--mm-border);
  border-radius: var(--mm-radius, 18px);
  background: var(--mm-glass, var(--mm-surface));
  box-shadow: var(--mm-shadow-panel, none);
}
.mm-integration-heading,
.mm-integration-brand,
.mm-integration-actions,
.mm-diagnostics-heading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}
.mm-integration-heading,
.mm-diagnostics-heading {
  justify-content: space-between;
}
.mm-integration-brand {
  min-width: 0;
}
.mm-integration-brand h2,
.mm-diagnostics-heading h3 {
  font-size: clamp(1.1rem, 2vw, 1.4rem);
  margin: 0;
  letter-spacing: -0.025em;
}
.mm-provider-icon {
  display: grid;
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  place-items: center;
  border-radius: var(--mm-control-radius, 12px);
  color: var(--mm-link);
  background: var(--mm-tint, var(--mm-raised));
  border: 1px solid var(--mm-tint-border, var(--mm-border));
}
.mm-integration-status {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 0.45rem 0.7rem;
  color: var(--mm-muted);
  border: 1px solid var(--mm-border);
  background: var(--mm-control-bg, var(--mm-surface));
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 650;
}
.mm-integration-status span {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: currentColor;
  flex-shrink: 0;
}
.mm-integration-status-connected {
  color: var(--mm-link);
  border-color: var(--mm-tint-border, var(--mm-border));
  background: var(--mm-tint, var(--mm-raised));
}
.mm-integration-help {
  color: var(--mm-muted);
  line-height: 1.6;
  margin: 0;
}
.mm-integration-form,
.mm-presentation-form {
  display: grid;
  gap: 14px;
  min-width: 0;
  background: var(--mm-control-bg, var(--mm-surface));
  border: 1px solid var(--mm-border);
  border-radius: var(--mm-control-radius, 12px);
  padding: clamp(12px, 2vw, 18px);
}
.mm-integration-field {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.mm-integration-field label {
  font-size: 0.8rem;
  font-weight: 650;
  color: var(--mm-muted);
}
.mm-integration-field input {
  width: 100%;
  min-width: 0;
  min-height: 44px;
  max-width: 100%;
}
.mm-presentation-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 230px), 1fr));
  align-items: start;
  gap: 16px;
}
.mm-field-help {
  font-size: 0.78rem;
}
.mm-presentation-validation {
  margin: 0;
  color: var(--mm-danger-text);
  font-size: 0.8rem;
}
.mm-integration-actions {
  align-items: stretch;
}
.mm-integration-disconnect {
  color: var(--mm-danger-text);
}
.mm-integration-feedback {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
}
.mm-integration-feedback p {
  color: var(--mm-muted);
  margin: 0;
  line-height: 1.5;
}
.mm-integration-feedback p[role='alert'] {
  color: var(--mm-danger-text);
}
.mm-diagnostics {
  display: grid;
  gap: 14px;
  padding-top: 18px;
  border-top: 1px solid var(--mm-border);
  min-width: 0;
}
.mm-diagnostics-heading {
  align-items: flex-start;
}
.mm-diagnostics-heading > div {
  flex: 1 1 240px;
  min-width: 0;
}
.mm-diagnostics-heading h3 {
  font-size: 1.05rem;
  margin-bottom: 7px;
}
.mm-diagnostic-results {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 105px), 1fr));
  gap: 10px;
  margin: 0;
}
.mm-diagnostic-results div {
  padding: 12px;
  background: var(--mm-tint, var(--mm-raised));
  border: 1px solid var(--mm-border);
  border-radius: var(--mm-control-radius, 12px);
  min-width: 0;
}
.mm-diagnostic-results dt {
  font-size: 0.78rem;
  color: var(--mm-muted);
}
.mm-diagnostic-results dd {
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  margin: 8px 0 0;
}
@media (max-width: 550px) {
  .mm-integration-actions > button,
  .mm-diagnostics-heading > button {
    flex: 1 1 100%;
  }
}
</style>
