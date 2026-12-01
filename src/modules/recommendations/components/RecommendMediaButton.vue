<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { isTvEnabled } from '~/core/tv-availability';
import { useI18n } from 'vue-i18n';
import { useUserStore } from '~/core/stores/UserStore';
import BaseModal from '~/core/components/BaseModal.vue';
import BaseIcon from '~/core/components/BaseIcon.vue';
import AccountIdentityBadges from '~/modules/progression/components/AccountIdentityBadges.vue';
import { showSuccess } from '~/core/utils/NotificationUtils';
import { RecommendationService } from '../service';
import {
  isRecommendationTmdbId,
  readRecommendationDraft,
  type RecommendationMediaType,
  type RecommendationRecipient,
} from '../contract';
import { recommendationPoster, recommendationTitle } from '../utils/mediaSnapshot';
const props = defineProps<{
  mediaType: RecommendationMediaType;
  tmdbId?: number | null;
  title?: string | null;
  poster?: string | null;
}>();
const { t } = useI18n();
const user = useUserStore();
const title = computed(() => recommendationTitle(props.title));
const tvEnabled = isTvEnabled(useRuntimeConfig().public.tvEnabled);
const allowed = computed(
  () =>
    user.user.isLoged &&
    isRecommendationTmdbId(props.tmdbId) &&
    Boolean(title.value) &&
    (props.mediaType === 'MOVIE' || tvEnabled),
);
const open = ref(false),
  loading = ref(false),
  sending = ref(false),
  uncertain = ref(false),
  error = ref(''),
  message = ref(''),
  selected = ref('');
const recipients = ref<RecommendationRecipient[]>([]),
  cursor = ref<string | null>(null);
const count = computed(() => Array.from(message.value).length);
let epoch = 0;
function reset(preserveUncertain = false) {
  epoch++;
  open.value = false;
  recipients.value = [];
  cursor.value = null;
  selected.value = '';
  message.value = '';
  loading.value = sending.value = false;
  if (!preserveUncertain) uncertain.value = false;
  error.value = uncertain.value ? 'recommendations.sendUncertain' : '';
}
watch(
  () => [user.user.generation, user.user.isLoged, props.mediaType, props.tmdbId],
  () => reset(),
  {
    flush: 'sync',
  },
);
onBeforeUnmount(() => reset());
async function load(more = false) {
  if (!allowed.value || !open.value || loading.value || (more && !cursor.value)) return;
  const started = epoch;
  loading.value = true;
  error.value = '';
  try {
    const page = await RecommendationService.recipients(
      more ? (cursor.value ?? undefined) : undefined,
    );
    if (started !== epoch || !open.value) return;
    recipients.value = more
      ? [
          ...recipients.value,
          ...page.items.filter(
            (item) => !recipients.value.some((old) => old.recipient_id === item.recipient_id),
          ),
        ]
      : page.items;
    cursor.value = page.next_cursor;
    if (!recipients.value.some((item) => item.recipient_id === selected.value)) selected.value = '';
  } catch {
    if (started === epoch) error.value = 'recommendations.loadError';
  } finally {
    if (started === epoch) loading.value = false;
  }
}
function begin() {
  if (!allowed.value || sending.value) return;
  reset(true);
  open.value = true;
  if (!uncertain.value) void load();
}
function changeOpen(value: boolean) {
  open.value = value;
  if (!value && !sending.value) reset(true);
}
async function send() {
  const tmdbId = props.tmdbId;
  if (
    !allowed.value ||
    !tmdbId ||
    sending.value ||
    uncertain.value ||
    count.value > 500 ||
    !recipients.value.some((r) => r.recipient_id === selected.value)
  )
    return;
  const draft = readRecommendationDraft({
    recipient_id: selected.value,
    media_type: props.mediaType,
    tmdb_id: tmdbId,
    title: title.value,
    poster_path: recommendationPoster(props.poster),
    message: message.value.trim() || null,
  });
  if (!draft) {
    error.value = 'recommendations.loadError';
    return;
  }
  const started = epoch;
  sending.value = true;
  error.value = '';
  try {
    await RecommendationService.send(draft);
    if (started !== epoch) return;
    showSuccess(() => t('recommendations.sendSuccess'));
    reset();
  } catch (err) {
    if (started !== epoch) return;
    const status = (err as { response?: { status?: number } })?.response?.status;
    if (status === 400 || status === 401 || status === 403 || status === 404 || status === 409) {
      error.value = 'recommendations.loadError';
      if (status === 403 || status === 404 || status === 409) {
        selected.value = '';
        recipients.value = [];
        cursor.value = null;
      }
    } else {
      uncertain.value = true;
      error.value = 'recommendations.sendUncertain';
    }
  } finally {
    if (started === epoch) sending.value = false;
  }
}
function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? '')
    .join('')
    .toUpperCase();
}
</script>
<template>
  <button
    v-if="allowed"
    type="button"
    class="mm-button mm-button-ghost mm-recommend-media"
    :disabled="sending"
    @click="begin"
  >
    <BaseIcon name="share" />{{ t('recommendations.recommend') }}
  </button>
  <BaseModal
    v-if="allowed && open"
    :model-value="open"
    :title="t('recommendations.title')"
    :persistent="sending"
    @update:model-value="changeOpen"
  >
    <form class="mm-recommend-form" @submit.prevent="send">
      <div class="mm-glass-panel mm-recommend-title">
        <span class="mm-eyebrow">{{ t('recommendations.recommend') }}</span>
        <strong>{{ title }}</strong>
      </div>
      <fieldset :disabled="sending || uncertain">
        <legend>{{ t('recommendations.selectRecipient') }}</legend>
        <p v-if="loading && !recipients.length" role="status" class="mm-muted">
          {{ t('recommendations.loadingRecipients') }}
        </p>
        <div v-else-if="!recipients.length && !error" class="mm-recommend-empty-friends">
          <p class="mm-muted">{{ t('recommendations.emptyRecipients') }}</p>
          <NuxtLink
            :to="{ name: 'friends', query: { view: 'CANDIDATES' } }"
            class="mm-button mm-button-ghost"
            @click="changeOpen(false)"
            >{{ t('friendships.findFriends') }} <BaseIcon name="arrow"
          /></NuxtLink>
        </div>
        <div class="mm-recommend-recipients">
          <label v-for="recipient in recipients" :key="recipient.recipient_id" class="mm-recipient">
            <input
              v-model="selected"
              type="radio"
              name="recipient"
              :value="recipient.recipient_id"
              required
            />
            <span class="mm-avatar-initials" aria-hidden="true">{{
              initials(recipient.display_name)
            }}</span>
            <span class="mm-recipient-name"
              >{{ recipient.display_name }}
              <AccountIdentityBadges :badge="recipient.progression_badge"
            /></span>
          </label>
        </div>
        <button
          v-if="cursor"
          type="button"
          class="mm-button"
          :disabled="loading"
          @click="load(true)"
        >
          {{ t('recommendations.moreRecipients') }}
        </button>
        <label class="mm-recommend-message">
          {{ t('recommendations.message') }}
          <textarea
            v-model="message"
            rows="3"
            maxlength="500"
            :placeholder="t('recommendations.messagePlaceholder')"
            class="mm-input"
          />
          <small class="mm-muted">{{ count }}/500</small>
        </label>
      </fieldset>
      <p v-if="error" class="mm-error" role="alert">{{ t(error) }}</p>
      <NuxtLink
        v-if="uncertain"
        :to="{ name: 'recommendations', query: { direction: 'OUTGOING' } }"
        class="mm-link"
        @click="changeOpen(false)"
        >{{ t('recommendations.checkSent') }}</NuxtLink
      >
      <button
        v-if="error && !uncertain && !recipients.length"
        type="button"
        class="mm-button"
        :disabled="loading"
        @click="load()"
      >
        {{ t('recommendations.retry') }}
      </button>
      <div class="mm-recommend-actions">
        <button type="button" class="mm-button" :disabled="sending" @click="changeOpen(false)">
          {{ t('recommendations.cancel') }}
        </button>
        <button
          type="submit"
          class="mm-button mm-button-primary"
          :disabled="!selected || loading || sending || uncertain || count > 500"
        >
          {{ t(sending ? 'recommendations.sending' : 'recommendations.send') }}
        </button>
      </div>
    </form>
  </BaseModal>
</template>
<style scoped>
.mm-recommend-form {
  display: grid;
  gap: 1rem;
}
.mm-recommend-title {
  display: grid;
  gap: 0.35rem;
  padding: 1rem;
  border: 1px solid var(--mm-border);
  border-radius: 14px;
  overflow-wrap: anywhere;
}
.mm-recommend-empty-friends {
  display: grid;
  justify-items: start;
  gap: 0.5rem;
}
.mm-recommend-empty-friends p {
  margin: 0;
}
.mm-recommend-form fieldset {
  display: grid;
  gap: 0.65rem;
  min-width: 0;
  padding: 0;
  margin: 0;
  border: 0;
}
.mm-recommend-form legend {
  font-weight: 650;
  margin-bottom: 0.5rem;
}
.mm-recommend-recipients {
  display: grid;
  gap: 0.35rem;
  max-height: 230px;
  overflow-y: auto;
  scrollbar-gutter: stable;
}
.mm-recipient {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
  padding: 0.55rem;
  border: 1px solid var(--mm-border);
  border-radius: 12px;
  cursor: pointer;
}
.mm-recipient:has(input:checked) {
  border-color: var(--mm-accent);
  background: color-mix(in srgb, var(--mm-accent) 10%, transparent);
}
.mm-recipient input {
  flex-shrink: 0;
  accent-color: var(--mm-accent);
}
.mm-avatar-initials {
  display: grid;
  place-items: center;
  flex-shrink: 0;
  width: 2.2rem;
  height: 2.2rem;
  border-radius: 50%;
  background: color-mix(in srgb, var(--mm-accent) 15%, transparent);
  font-weight: 700;
}
.mm-recipient-name {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.3rem;
  min-width: 0;
  overflow-wrap: anywhere;
}
.mm-recommend-message {
  display: grid;
  gap: 0.35rem;
}
.mm-recommend-message textarea {
  resize: vertical;
  min-height: 74px;
  max-height: 200px;
}
.mm-recommend-message small {
  justify-self: end;
}
.mm-recommend-actions {
  display: flex;
  justify-content: flex-end;
  gap: 0.5rem;
  flex-wrap: wrap;
}
</style>
