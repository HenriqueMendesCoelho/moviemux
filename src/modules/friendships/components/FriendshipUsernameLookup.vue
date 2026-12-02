<script setup lang="ts">
import AccountAvatar from '~/core/components/AccountAvatar.vue';
import { computed, onBeforeUnmount, onMounted, ref, useId, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import BaseIcon from '~/core/components/BaseIcon.vue';
import AccountIdentityBadges from '~/modules/progression/components/AccountIdentityBadges.vue';
import { normalizeFriendshipUsername, type FriendshipUsernameResult } from '../contract';
import { FriendshipService } from '../service';

const emit = defineEmits<{ requested: [] }>();
const { t } = useI18n();
const user = useUserStore();
const session = computed(() =>
  user.user.isLoged && user.user.id && user.user.generation
    ? user.user.id + ':' + user.user.generation
    : '',
);
const id = useId();
const query = ref('');
const normalized = computed(() => normalizeFriendshipUsername(query.value));
const result = ref<FriendshipUsernameResult>();
const loading = ref(false);
const sending = ref(false);
const error = ref('');
const notice = ref(false);
let active = false;
let epoch = 0;
let request = 0;
function reset() {
  epoch++;
  request++;
  query.value = '';
  result.value = undefined;
  loading.value = sending.value = notice.value = false;
  error.value = '';
}
function current(started: number, key: string, attempt: number) {
  return (
    active && started === epoch && key === session.value && Boolean(key) && attempt === request
  );
}
watch(
  query,
  () => {
    request++;
    result.value = undefined;
    loading.value = false;
    notice.value = false;
    error.value = '';
  },
  { flush: 'sync' },
);
watch(session, reset, { flush: 'sync' });
onMounted(() => {
  active = true;
});
onBeforeUnmount(() => {
  active = false;
  reset();
});
async function lookup() {
  const username = normalized.value;
  const key = session.value;
  if (!active || !key || !username || loading.value || sending.value) return;
  const started = epoch;
  const attempt = ++request;
  result.value = undefined;
  error.value = '';
  notice.value = false;
  loading.value = true;
  try {
    const found = await FriendshipService.lookupUsername(username);
    if (!current(started, key, attempt) || normalized.value !== username) return;
    if (found.username !== username) {
      error.value = 'usernameUnavailable';
      return;
    }
    result.value = found;
  } catch {
    if (current(started, key, attempt)) error.value = 'usernameUnavailable';
  } finally {
    if (current(started, key, attempt)) loading.value = false;
  }
}
async function sendRequest() {
  const username = result.value?.username;
  const key = session.value;
  if (
    !active ||
    !key ||
    !username ||
    username !== normalized.value ||
    loading.value ||
    sending.value
  )
    return;
  const started = epoch;
  const attempt = ++request;
  sending.value = true;
  error.value = '';
  notice.value = false;
  try {
    await FriendshipService.requestByUsername(username);
    if (!current(started, key, attempt)) return;
    result.value = undefined;
    notice.value = true;
    emit('requested');
  } catch {
    if (current(started, key, attempt)) {
      // No automatic retry and no stale identity. A fresh exact lookup is
      // required before a subsequent explicit attempt.
      result.value = undefined;
      error.value = 'usernameRequestUncertain';
      emit('requested');
    }
  } finally {
    if (current(started, key, attempt)) sending.value = false;
  }
}
</script>

<template>
  <section
    class="mm-panel mm-glass-panel mm-friendship-username-lookup"
    :aria-labelledby="id + '-heading'"
  >
    <h3 :id="id + '-heading'">{{ t('friendships.usernameLookupTitle') }}</h3>
    <p class="mm-muted">{{ t('friendships.usernameLookupDescription') }}</p>
    <form class="mm-username-lookup-form" @submit.prevent="lookup">
      <label :for="id + '-lookup'">{{ t('friendships.usernameLookupLabel') }}</label>
      <div class="mm-username-lookup-controls">
        <input
          :id="id + '-lookup'"
          v-model="query"
          class="mm-input"
          type="text"
          maxlength="31"
          autocomplete="off"
          autocapitalize="none"
          :spellcheck="false"
          :disabled="sending"
          :placeholder="t('friendships.usernamePlaceholder')"
          :aria-describedby="id + '-hint'"
        />
        <button
          type="submit"
          class="mm-button mm-button-primary"
          :disabled="!normalized || loading || sending"
        >
          <BaseIcon name="search" />
          {{ t(loading ? 'friendships.usernameLooking' : 'friendships.usernameLookup') }}
        </button>
      </div>
      <small :id="id + '-hint'" class="mm-muted">{{ t('friendships.usernameGuidance') }}</small>
    </form>
    <p v-if="error" role="alert" class="mm-danger">{{ t('friendships.' + error) }}</p>
    <p v-if="notice" role="status" class="mm-username-lookup-success">
      {{ t('friendships.requestSuccess') }}
    </p>
    <article v-if="result" class="mm-username-lookup-result">
      <div class="mm-username-lookup-identity">
        <AccountAvatar
          class="mm-username-avatar"
          :name="result.display_name"
          :avatar-url="result.avatar_url"
        />
        <div>
          <strong>{{ result.display_name }}</strong>
          <p class="mm-username-handle">
            <span>{{ '@' + result.username }}</span>
            <AccountIdentityBadges :badge="result.progression_badge" />
          </p>
        </div>
      </div>
      <button
        type="button"
        class="mm-button mm-button-primary mm-username-request"
        :disabled="sending"
        @click="sendRequest"
      >
        {{ t(sending ? 'friendships.usernameSendingRequest' : 'friendships.request') }}
      </button>
    </article>
  </section>
</template>

<style scoped>
.mm-friendship-username-lookup {
  display: grid;
  gap: 0.65rem;
  min-width: 0;
  padding: 1rem;
}
.mm-friendship-username-lookup h3,
.mm-friendship-username-lookup p {
  margin: 0;
  overflow-wrap: anywhere;
}
.mm-friendship-username-lookup p {
  line-height: 1.45;
}
.mm-username-lookup-form {
  display: grid;
  gap: 0.4rem;
  min-width: 0;
}
.mm-username-lookup-controls {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0.5rem;
  min-width: 0;
}
.mm-username-lookup-controls input {
  min-width: 0;
  width: 100%;
}
.mm-username-lookup-controls button,
.mm-username-request {
  min-height: 44px;
}
.mm-username-lookup-result {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 1rem;
  border: 1px solid var(--mm-tint-border);
  background: var(--mm-tint);
  border-radius: 0.8rem;
  padding: 0.85rem;
  min-width: 0;
}
.mm-username-lookup-identity {
  display: flex;
  align-items: center;
  gap: 0.6rem;
  min-width: 0;
}
.mm-username-avatar {
  flex: 0 0 42px;
  width: 42px;
  height: 42px;
}
.mm-username-lookup-identity > div {
  min-width: 0;
  overflow-wrap: anywhere;
}
.mm-username-lookup-identity strong {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.35rem;
}
.mm-username-handle {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  min-width: 0;
}
.mm-username-handle > span {
  min-width: 0;
  overflow-wrap: anywhere;
}
.mm-username-handle,
.mm-username-lookup-success {
  color: var(--mm-link);
}
@media (max-width: 520px) {
  .mm-username-lookup-controls {
    grid-template-columns: minmax(0, 1fr);
  }
  .mm-username-request {
    width: 100%;
  }
}
</style>
