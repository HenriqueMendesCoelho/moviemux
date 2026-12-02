<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import SelfIdentityBadges from '~/modules/progression/components/SelfIdentityBadges.vue';
import { normalizeFriendshipUsername, type FriendshipUsernameState } from '../contract';
import { FriendshipService } from '../service';

const { t, locale } = useI18n();
const user = useUserStore();
const session = computed(() =>
  user.user.isLoged && user.user.id && user.user.generation
    ? user.user.id + ':' + user.user.generation
    : '',
);
const id = useId();
const state = ref<FriendshipUsernameState>();
const loading = ref(false);
const saving = ref(false);
const editing = ref(false);
const draft = ref('');
const loadError = ref(false);
const saveError = ref(false);
const notice = ref(false);
const needsRead = ref(false);
const input = ref<HTMLInputElement>();
const editButton = ref<HTMLButtonElement>();
let active = false;
let epoch = 0;
const normalized = computed(() => normalizeFriendshipUsername(draft.value));
const changeAt = computed(() => state.value?.can_change_at || null);
const canChange = computed(() =>
  Boolean(state.value && (!changeAt.value || Date.parse(changeAt.value) <= Date.now())),
);
const validChange = computed(() =>
  Boolean(normalized.value && normalized.value !== state.value?.username && canChange.value),
);
const dateLabel = computed(() =>
  changeAt.value
    ? new Intl.DateTimeFormat(locale.value, { dateStyle: 'long', timeStyle: 'short' }).format(
        new Date(changeAt.value),
      )
    : '',
);

function reset() {
  epoch++;
  state.value = undefined;
  loading.value = saving.value = editing.value = false;
  draft.value = '';
  loadError.value = saveError.value = notice.value = needsRead.value = false;
}
function current(started: number, key: string) {
  return active && started === epoch && key === session.value && Boolean(key);
}
async function load() {
  if (!active || !session.value || loading.value || saving.value || editing.value) return;
  const started = epoch;
  const key = session.value;
  loading.value = true;
  loadError.value = false;
  try {
    const result = await FriendshipService.username();
    if (!current(started, key)) return;
    state.value = result;
    needsRead.value = false;
  } catch (error) {
    if (!current(started, key)) return;
    const status = (error as { response?: { status?: number } })?.response?.status;
    if (status === 401 || status === 403) state.value = undefined;
    loadError.value = true;
  } finally {
    if (current(started, key)) loading.value = false;
  }
}
async function edit() {
  if (!session.value || !canChange.value || loading.value || saving.value || needsRead.value)
    return;
  draft.value = state.value?.username || '';
  saveError.value = notice.value = false;
  editing.value = true;
  await nextTick();
  input.value?.focus();
}
function cancel() {
  if (saving.value) return;
  editing.value = false;
  draft.value = '';
  void nextTick(() => editButton.value?.focus());
}
async function save() {
  const username = normalized.value;
  if (
    !active ||
    !session.value ||
    !username ||
    !validChange.value ||
    saving.value ||
    needsRead.value ||
    !editing.value
  )
    return;
  const started = epoch;
  const key = session.value;
  saving.value = true;
  loadError.value = saveError.value = notice.value = false;
  try {
    const result = await FriendshipService.setUsername(username);
    if (!current(started, key)) return;
    state.value = result;
    editing.value = false;
    draft.value = '';
    notice.value = true;
  } catch {
    if (!current(started, key)) return;
    // A lost receipt does not prove the change failed. Re-read own state before
    // another write; never generate an identifier from other profile fields.
    editing.value = false;
    draft.value = '';
    saveError.value = true;
    needsRead.value = true;
  } finally {
    if (current(started, key)) {
      saving.value = false;
      if (needsRead.value) {
        await load();
        if (current(started, key) && !needsRead.value && state.value?.username === username) {
          saveError.value = false;
          notice.value = true;
        }
      }
      if (current(started, key)) void nextTick(() => editButton.value?.focus());
    }
  }
}
function refreshVisible() {
  if (document.visibilityState !== 'hidden') void load();
}
watch(
  session,
  () => {
    reset();
    if (active) void load();
  },
  { flush: 'sync' },
);
onMounted(() => {
  active = true;
  void load();
  window.addEventListener('focus', refreshVisible);
});
onBeforeUnmount(() => {
  active = false;
  window.removeEventListener('focus', refreshVisible);
  reset();
});
</script>

<template>
  <section
    class="mm-panel mm-glass-panel mm-own-friendship-username"
    :aria-labelledby="id + '-heading'"
    :aria-busy="loading || saving"
  >
    <header>
      <div>
        <h2 :id="id + '-heading'">{{ t('friendships.ownUsernameTitle') }}</h2>
        <p class="mm-muted">{{ t('friendships.ownUsernameDescription') }}</p>
      </div>
      <span v-if="state?.username" class="mm-own-username-identity">
        <span class="mm-own-username-value">{{ '@' + state.username }}</span>
        <SelfIdentityBadges />
      </span>
    </header>
    <p v-if="loading && !state" role="status" class="mm-muted">
      {{ t('friendships.usernameLoading') }}
    </p>
    <template v-if="state">
      <p v-if="!state.username" class="mm-muted">{{ t('friendships.usernameUnset') }}</p>
      <p v-if="!canChange && dateLabel" class="mm-muted mm-username-cooldown">
        {{ t('friendships.usernameChangeAt', { date: dateLabel }) }}
      </p>
      <button
        v-if="!editing"
        ref="editButton"
        type="button"
        class="mm-button mm-button-ghost mm-username-edit"
        :disabled="!canChange || loading || saving || needsRead"
        @click="edit"
      >
        {{ t(state.username ? 'friendships.usernameEdit' : 'friendships.usernameSet') }}
      </button>
      <form v-else class="mm-username-form" @submit.prevent="save">
        <label :for="id + '-input'">{{ t('friendships.usernameLabel') }}</label>
        <input
          :id="id + '-input'"
          ref="input"
          v-model="draft"
          class="mm-input"
          type="text"
          maxlength="31"
          autocomplete="off"
          autocapitalize="none"
          :spellcheck="false"
          :disabled="saving"
          :aria-describedby="id + '-guidance'"
          :placeholder="t('friendships.usernamePlaceholder')"
        />
        <p :id="id + '-guidance'" class="mm-muted mm-username-guidance">
          {{ t('friendships.usernameGuidance') }}
        </p>
        <p v-if="draft && !normalized" role="status" class="mm-danger">
          {{ t('friendships.usernameInvalid') }}
        </p>
        <p class="mm-muted">{{ t('friendships.usernameReservation') }}</p>
        <div class="mm-username-actions">
          <button
            type="button"
            class="mm-button mm-button-ghost"
            :disabled="saving"
            @click="cancel"
          >
            {{ t('friendships.cancel') }}
          </button>
          <button
            type="submit"
            class="mm-button mm-button-primary"
            :disabled="saving || !validChange || needsRead"
          >
            {{ t(saving ? 'friendships.usernameSaving' : 'friendships.usernameSave') }}
          </button>
        </div>
      </form>
    </template>
    <p v-if="notice" role="status" class="mm-username-success">
      {{ t('friendships.usernameSaved') }}
    </p>
    <p v-if="saveError" role="alert" class="mm-danger">{{ t('friendships.usernameSaveError') }}</p>
    <p v-if="loadError" role="alert" class="mm-danger">
      {{ t('friendships.usernameLoadError') }}
      <button type="button" class="mm-link" :disabled="loading || saving" @click="load">
        {{ t('friendships.retry') }}
      </button>
    </p>
  </section>
</template>

<style scoped>
.mm-own-friendship-username {
  display: grid;
  gap: 0.8rem;
  min-width: 0;
  padding: clamp(0.9rem, 2.4vw, 1.4rem);
}
.mm-own-friendship-username header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: start;
  gap: 0.7rem;
  min-width: 0;
}
.mm-own-friendship-username h2 {
  font-size: 1.15rem;
  margin: 0 0 0.35rem;
}
.mm-own-friendship-username p {
  margin: 0;
  line-height: 1.5;
  overflow-wrap: anywhere;
}
.mm-own-username-identity {
  display: inline-flex;
  align-items: center;
  gap: 0.3rem;
  min-width: 0;
  font-weight: 700;
  color: var(--mm-link);
  border: 1px solid var(--mm-tint-border);
  background: var(--mm-tint);
  padding: 0.5rem 0.75rem;
  border-radius: 0.7rem;
  overflow-wrap: anywhere;
  max-width: 100%;
}
.mm-own-username-value {
  min-width: 0;
  overflow-wrap: anywhere;
}
.mm-username-edit {
  min-height: 44px;
  justify-self: start;
}
.mm-username-form {
  display: grid;
  gap: 0.5rem;
  min-width: 0;
}
.mm-username-form input {
  width: 100%;
  min-width: 0;
}
.mm-username-guidance {
  font-size: 0.8rem;
}
.mm-username-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: end;
  gap: 0.5rem;
}
.mm-username-actions button {
  min-height: 44px;
}
.mm-username-success {
  color: var(--mm-link);
}
</style>
