<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useNuxtApp } from '#imports';
import { useI18n } from 'vue-i18n';
import BaseModal from '~/core/components/BaseModal.vue';
import { useUserStore } from '~/core/stores/UserStore';
import { XpEventService } from '~/modules/progression/services/XpEventService';
import {
  localXpInstant,
  readXpSchedule,
  type XpEvent,
} from '~/modules/progression/utils/xpEventContract';

const { t, locale } = useI18n();
const nuxt = useNuxtApp();
const user = useUserStore();
const authorized = computed(
  () => user.user.isLoged && user.isAdmin && Boolean(user.user.generation),
);
const events = ref<XpEvent[]>([]);
const title = ref('');
const starts = ref('');
const ends = ref('');
const ready = ref(false);
const busy = ref(false);
const feedback = ref('');
const failure = ref('');
const cancelTarget = ref<XpEvent>();
let changed = false;
let request: AbortController | undefined;
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const formatter = computed(
  () => new Intl.DateTimeFormat(locale.value, { dateStyle: 'short', timeStyle: 'short' }),
);

function when(value: string) {
  return formatter.value.format(new Date(value));
}
function state(event: XpEvent) {
  if (event.canceled_at) return 'eventCanceled';
  const now = Date.now();
  if (Date.parse(event.ends_at) <= now) return 'eventEnded';
  return Date.parse(event.starts_at) <= now ? 'eventOngoing' : 'eventUpcoming';
}
async function run(action: (signal: AbortSignal) => Promise<void>) {
  if (!authorized.value || busy.value) return;
  const current = new AbortController();
  request = current;
  busy.value = true;
  failure.value = '';
  feedback.value = '';
  try {
    await action(current.signal);
  } catch {
    if (!current.signal.aborted) failure.value = 'eventError';
  } finally {
    if (request === current) {
      busy.value = false;
      request = undefined;
    }
  }
}
function load() {
  return run(async (signal) => {
    const list = await nuxt.runWithContext(() => XpEventService.list(signal));
    if (!signal.aborted) {
      events.value = list;
      ready.value = true;
    }
  });
}
function schedule() {
  const window = readXpSchedule({
    title: title.value.trim(),
    starts_at: localXpInstant(starts.value),
    ends_at: localXpInstant(ends.value),
  });
  if (!window || Date.parse(window.starts_at) <= Date.now()) {
    failure.value = 'eventInvalid';
    return;
  }
  return run(async (signal) => {
    const event = await nuxt.runWithContext(() => XpEventService.schedule(window, signal));
    if (signal.aborted) return;
    events.value = [event, ...events.value.filter((item) => item.id !== event.id)];
    title.value = starts.value = ends.value = '';
    feedback.value = 'eventScheduled';
  });
}
function cancel() {
  const target = cancelTarget.value;
  if (!target) return;
  return run(async (signal) => {
    await nuxt.runWithContext(() => XpEventService.cancel(target.id, signal));
    if (signal.aborted) return;
    events.value = events.value.map((item) =>
      item.id === target.id ? { ...item, canceled_at: new Date().toISOString() } : item,
    );
    cancelTarget.value = undefined;
    feedback.value = 'eventCanceledSuccess';
  });
}
function reset() {
  request?.abort();
  request = undefined;
  ready.value = busy.value = false;
  events.value = [];
  title.value = starts.value = ends.value = failure.value = feedback.value = '';
  cancelTarget.value = undefined;
}
watch(
  () => [authorized.value, user.user.generation],
  () => {
    reset();
    if (changed) void load();
  },
  { flush: 'sync' },
);
onMounted(() => {
  changed = true;
  void load();
});
onBeforeUnmount(reset);
</script>

<template>
  <section v-if="authorized" class="mm-form xp-admin" :aria-busy="busy">
    <h2>{{ t('progression.eventTab') }}</h2>
    <p class="mm-muted">{{ t('progression.eventIntro', { timezone }) }}</p>
    <p v-if="failure && !cancelTarget" class="mm-error" role="alert">
      {{ t('progression.' + failure) }}
    </p>
    <p v-if="feedback" role="status">{{ t('progression.' + feedback) }}</p>
    <button v-if="!ready && !busy" type="button" class="mm-button" @click="load">
      {{ t('progression.retry') }}
    </button>
    <form v-if="ready" class="xp-admin-form" @submit.prevent="schedule">
      <label
        >{{ t('progression.eventName') }}
        <input v-model="title" class="mm-input" maxlength="80" required :disabled="busy" />
      </label>
      <label
        >{{ t('progression.eventStart') }}
        <input v-model="starts" class="mm-input" type="datetime-local" required :disabled="busy" />
      </label>
      <label
        >{{ t('progression.eventEnd') }}
        <input v-model="ends" class="mm-input" type="datetime-local" required :disabled="busy" />
      </label>
      <button type="submit" class="mm-button mm-button-primary" :disabled="busy">
        {{ t('progression.eventSchedule') }}
      </button>
    </form>
    <p v-if="ready && !events.length" class="mm-muted">{{ t('progression.eventEmpty') }}</p>
    <ul v-else-if="events.length" class="xp-admin-list">
      <li v-for="event in events" :key="event.id">
        <div>
          <strong>{{ event.title }}</strong>
          <p class="mm-muted">{{ when(event.starts_at) }} → {{ when(event.ends_at) }}</p>
        </div>
        <span>{{ t('progression.' + state(event)) }}</span>
        <button
          v-if="['eventOngoing', 'eventUpcoming'].includes(state(event))"
          type="button"
          class="mm-button mm-button-ghost"
          :disabled="busy"
          @click="cancelTarget = event"
        >
          {{ t('progression.eventCancel') }}
        </button>
      </li>
    </ul>
    <BaseModal
      :model-value="Boolean(cancelTarget)"
      :title="t('progression.eventCancel')"
      :persistent="busy"
      @update:model-value="
        (open) => {
          if (!open) cancelTarget = undefined;
        }
      "
    >
      <p>{{ t('progression.eventCancelConfirm', { title: cancelTarget?.title }) }}</p>
      <p v-if="failure" class="mm-error" role="alert">{{ t('progression.' + failure) }}</p>
      <button type="button" class="mm-button" :disabled="busy" @click="cancel">
        {{ t('progression.eventCancel') }}
      </button>
    </BaseModal>
  </section>
</template>

<style scoped>
.xp-admin-form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
  gap: 1rem;
  align-items: end;
}
.xp-admin-form label {
  display: grid;
  gap: 0.35rem;
  min-width: 0;
}
.xp-admin-form input {
  min-width: 0;
  width: 100%;
}
.xp-admin-list {
  list-style: none;
  padding: 0;
}
.xp-admin-list li {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.75rem;
  padding: 0.75rem 0;
  border-bottom: 1px solid var(--mm-border);
  overflow-wrap: anywhere;
}
.xp-admin-list li div {
  margin-inline-end: auto;
}
.xp-admin-list p {
  margin: 0.25rem 0 0;
}
</style>
