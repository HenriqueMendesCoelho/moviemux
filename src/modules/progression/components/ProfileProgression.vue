<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { useProgressionStore } from '../utils/progressionStore';
import { loadBadgeArtwork, type BadgeArtwork } from '../utils/badgeArtwork';
import { useUserStore } from '~/core/stores/UserStore';
import { formatXp, milestones, progressRatio, type Milestone } from '../utils/progressionContract';
import LevelBadge from './LevelBadge.vue';
import LegacyMedal from './LegacyMedal.vue';
import MysteryLevelBadge from './MysteryLevelBadge.vue';
import XpEarningGuide from './XpEarningGuide.vue';

const { t, locale } = useI18n();
const store = useProgressionStore();
const session = useUserStore();
const artwork = shallowRef<Partial<Record<Milestone, BadgeArtwork>>>({});
let artworkRequest = 0;
const galleryOpen = ref(false);
const progress = computed(() => store.data);
const percent = computed(() => (progress.value ? progressRatio(progress.value) : 0));
const earnedCount = computed(
  () => milestones.filter((level) => level <= (progress.value?.level ?? 1)).length,
);
const nextBadge = computed(() => milestones.find((level) => level > (progress.value?.level ?? 1)));
const fmt = (value: string) => formatXp(value, locale.value);
const levelNumber = (level: number) => new Intl.NumberFormat(locale.value).format(level);
const currentBadge = computed(() => {
  const level = progress.value?.highest_level_badge;
  return level ? artwork.value[level] : undefined;
});
watch(
  [
    () => progress.value?.level,
    () => progress.value?.highest_level_badge,
    galleryOpen,
    () => session.user.generation,
  ],
  ([level, highest, expanded, generation], old) => {
    const request = ++artworkRequest;
    if (old?.[3] !== undefined && old[3] !== generation) {
      // Do not even request old earned assets during an account transition.
      artwork.value = {};
      galleryOpen.value = false;
      return;
    }
    const previous = artwork.value;
    const earned = level === undefined ? [] : milestones.filter((threshold) => threshold <= level);
    artwork.value = Object.fromEntries(
      earned.flatMap((threshold) =>
        previous[threshold] ? [[threshold, previous[threshold]]] : [],
      ),
    );
    const needed = expanded ? earned : highest ? [highest] : [];
    for (const threshold of needed) {
      if (artwork.value[threshold]) continue;
      void loadBadgeArtwork(threshold).then((asset) => {
        if (!asset || request !== artworkRequest) return;
        artwork.value = { ...artwork.value, [threshold]: asset };
      });
    }
  },
  { immediate: true, flush: 'sync' },
);
onBeforeUnmount(() => artworkRequest++);
onMounted(() => void store.load());
</script>

<template>
  <section
    class="mm-card mm-glass-panel xp-profile tw:relative tw:mt-6 tw:min-w-0 tw:overflow-hidden tw:rounded-2xl tw:p-4 tw:sm:p-7"
    aria-labelledby="xp-hero-heading"
    :aria-busy="store.loading"
  >
    <div
      aria-hidden="true"
      class="tw:pointer-events-none tw:absolute tw:-top-36 tw:right-0 tw:h-80 tw:w-80 tw:max-w-full tw:rounded-full tw:bg-violet-500/10 tw:blur-[90px]"
    />
    <header class="tw:relative tw:mb-5 tw:flex tw:items-center tw:justify-between tw:gap-3">
      <div>
        <p class="mm-eyebrow tw:mb-0 tw:mt-0">{{ t('progression.eyebrow') }}</p>
        <h2
          id="xp-hero-heading"
          class="tw:mt-1 tw:text-xl tw:font-bold tw:tracking-tight tw:sm:text-2xl tw:mb-0"
        >
          {{ t('progression.title') }}
        </h2>
        <p class="mm-muted tw:mt-1 tw:text-sm tw:mb-0">{{ t('progression.subtitle') }}</p>
      </div>
      <span
        v-if="progress"
        class="tw:shrink-0 tw:rounded-full tw:border tw:border-violet-500/25 tw:bg-violet-500/10 tw:px-3 tw:py-1.5 tw:text-xs tw:font-bold xp-accent"
        >XP</span
      >
    </header>
    <XpEarningGuide />
    <div v-if="!progress">
      <p v-if="store.error" role="alert" class="mm-muted tw:text-sm tw:mb-0 tw:mt-0">
        {{ t('progression.failed') }}
      </p>
      <p v-else role="status" class="mm-muted tw:text-sm tw:mb-0 tw:mt-0">
        {{ t('progression.loading') }}
      </p>
      <button v-if="store.error" class="mm-btn tw:mt-3" @click="store.load">
        {{ t('progression.retry') }}
      </button>
      <div
        v-else
        class="tw:mt-4 tw:h-24 tw:animate-pulse tw:rounded-xl tw:bg-violet-500/10 tw:motion-reduce:animate-none"
        aria-hidden="true"
      />
    </div>
    <template v-else>
      <div
        v-if="store.error"
        role="alert"
        class="tw:mb-3 tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:rounded-lg tw:border tw:border-mm-border tw:p-3"
      >
        <p class="mm-muted tw:m-0 tw:text-sm">{{ t('progression.refreshFailed') }}</p>
        <button class="mm-btn" @click="store.load">{{ t('progression.retry') }}</button>
      </div>
      <div
        class="xp-status-box tw:relative tw:rounded-2xl tw:border tw:border-violet-500/20 tw:bg-violet-500/[.045] tw:p-4 tw:sm:p-5"
      >
        <div
          class="tw:grid tw:min-w-0 tw:gap-4 tw:sm:grid-cols-[auto_minmax(0,1fr)] tw:sm:items-center tw:sm:gap-6"
        >
          <div class="tw:flex tw:items-center tw:gap-3">
            <LevelBadge
              v-if="currentBadge"
              :artwork="currentBadge"
              :earned="true"
              class="xp-current-badge tw:w-[60px]! tw:sm:w-[82px]!"
            />
            <div
              v-else
              class="xp-level-symbol tw:grid tw:h-14 tw:w-14 tw:shrink-0 tw:place-items-center tw:rounded-2xl tw:border tw:border-violet-400/30 tw:bg-violet-500/10 tw:sm:h-[76px] tw:sm:w-[76px]"
            >
              <svg
                viewBox="0 0 40 40"
                class="tw:h-9 tw:w-9 xp-accent"
                aria-hidden="true"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linejoin="round"
              >
                <path d="m20 3 16 9v16l-16 9L4 28V12z" />
                <path d="m20 10 9 5v10l-9 5-9-5V15z" />
                <path
                  d="m20 14 2.4 4.2 4.6.8-3.4 3.4.8 4.6-4.4-2.2-4.4 2.2.8-4.6-3.4-3.4 4.6-.8z"
                  fill="currentColor"
                  stroke="none"
                />
              </svg>
            </div>
            <div class="tw:min-w-0">
              <p
                class="mm-muted tw:m-0 tw:text-[.7rem] tw:font-semibold tw:uppercase tw:tracking-[.14em]"
              >
                {{ t('progression.currentLevel') }}
              </p>
              <p
                class="tw:m-0 tw:break-words tw:text-4xl tw:font-black tw:leading-tight tw:tracking-[-.045em] tw:tabular-nums tw:sm:text-5xl"
              >
                {{ levelNumber(progress.level) }}
              </p>
            </div>
          </div>
          <div class="tw:min-w-0">
            <div
              class="tw:mb-2 tw:flex tw:flex-wrap tw:items-baseline tw:justify-between tw:gap-x-3 tw:gap-y-1"
            >
              <span class="tw:text-sm tw:font-bold">{{
                t('progression.nextLevel', { level: levelNumber(progress.level + 1) })
              }}</span>
              <span class="tw:break-all tw:text-xs tw:font-bold tw:tabular-nums xp-accent"
                >{{ fmt(progress.xp_into_level) }} XP
                <span class="mm-muted tw:font-medium">{{ t('progression.inLevel') }}</span></span
              >
            </div>
            <div
              role="progressbar"
              :aria-label="t('progression.progressLabel')"
              :aria-valuenow="percent"
              aria-valuemin="0"
              aria-valuemax="100"
              :aria-valuetext="t('progression.remaining', { xp: fmt(progress.xp_to_next_level) })"
              class="xp-track tw:relative tw:h-[17px] tw:overflow-hidden tw:rounded-full tw:border tw:border-violet-500/15 tw:bg-violet-500/10"
            >
              <div
                class="xp-fill tw:relative tw:h-full tw:rounded-full tw:bg-gradient-to-r tw:from-indigo-500 tw:via-violet-500 tw:to-fuchsia-400 tw:transition-[width] tw:duration-500 tw:motion-reduce:transition-none"
                :style="{ width: percent + '%' }"
              />
              <div
                aria-hidden="true"
                class="xp-ticks tw:pointer-events-none tw:absolute tw:inset-0"
              />
            </div>
            <p class="mm-muted tw:mt-2 tw:text-xs tw:mb-0">
              {{ t('progression.remaining', { xp: fmt(progress.xp_to_next_level) }) }}
            </p>
          </div>
        </div>
        <div
          class="tw:mt-5 tw:grid tw:grid-cols-2 tw:gap-3 tw:border-t tw:border-violet-500/15 tw:pt-4 tw:sm:grid-cols-3"
        >
          <div class="tw:min-w-0">
            <p class="mm-muted tw:text-xs tw:mb-0 tw:mt-0">{{ t('progression.totalXp') }}</p>
            <p class="tw:mt-1 tw:break-all tw:text-lg tw:font-extrabold tw:tabular-nums tw:mb-0">
              {{ fmt(progress.total_xp) }} <span class="tw:text-xs xp-accent">XP</span>
            </p>
          </div>
          <div class="tw:min-w-0">
            <p class="mm-muted tw:text-xs tw:mb-0 tw:mt-0">{{ t('progression.badgesEarned') }}</p>
            <p class="tw:mt-1 tw:text-lg tw:font-extrabold tw:tabular-nums tw:mb-0">
              {{ earnedCount }}
              <span class="mm-muted tw:text-sm tw:font-normal">/ {{ milestones.length }}</span>
            </p>
          </div>
          <div class="tw:col-span-2 tw:sm:col-span-1">
            <p class="mm-muted tw:text-xs tw:mb-0 tw:mt-0">{{ t('progression.nextBadge') }}</p>
            <p
              v-if="nextBadge"
              class="tw:mt-1 tw:text-lg tw:font-extrabold tw:tabular-nums tw:mb-0"
            >
              {{ t('progression.level', { level: levelNumber(nextBadge) }) }}
            </p>
            <p v-else class="tw:mt-1 tw:text-sm tw:font-bold tw:mb-0">
              {{ t('progression.allEarned') }}
            </p>
          </div>
        </div>
      </div>
      <section
        class="xp-gallery tw:relative tw:mt-5 tw:min-w-0"
        aria-labelledby="xp-gallery-heading"
      >
        <h3 id="xp-gallery-heading" class="tw:m-0">
          <button
            type="button"
            class="xp-gallery-toggle"
            :aria-expanded="galleryOpen"
            aria-controls="xp-gallery-content"
            @click="galleryOpen = !galleryOpen"
          >
            <span class="xp-gallery-toggle-copy">
              <strong>{{ t('progression.galleryTitle') }}</strong>
              <span class="mm-muted">{{ t('progression.galleryHint') }}</span>
            </span>
            <span class="xp-gallery-count tw:tabular-nums"
              >{{ earnedCount }}/{{ milestones.length }}</span
            >
            <svg
              viewBox="0 0 20 20"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
              class="xp-gallery-chevron"
              :class="{ 'xp-gallery-chevron-open': galleryOpen }"
            >
              <path d="m5 7.5 5 5 5-5" />
            </svg>
          </button>
        </h3>
        <div id="xp-gallery-content" :hidden="!galleryOpen">
          <div v-if="galleryOpen" class="xp-gallery-content">
            <section class="tw:relative tw:mt-5 tw:min-w-0" aria-labelledby="xp-badges-heading">
              <div
                class="tw:mb-3 tw:flex tw:flex-wrap tw:items-baseline tw:justify-between tw:gap-2"
              >
                <div>
                  <h3
                    id="xp-badges-heading"
                    class="tw:text-lg tw:font-bold tw:tracking-tight tw:mb-0 tw:mt-0"
                  >
                    {{ t('progression.milestones') }}
                  </h3>
                  <p class="mm-muted tw:mt-1 tw:text-sm tw:mb-0">
                    {{ t('progression.milestoneSubtitle') }}
                  </p>
                </div>
                <span class="mm-muted tw:text-xs tw:font-semibold tw:tabular-nums"
                  >{{ earnedCount }}/{{ milestones.length }}</span
                >
              </div>
              <ul
                class="tw:m-0 tw:grid tw:list-none tw:grid-cols-2 tw:gap-2 tw:p-0 tw:min-[420px]:grid-cols-3 tw:sm:grid-cols-4 tw:md:grid-cols-5 tw:lg:grid-cols-6 tw:xl:grid-cols-7"
              >
                <li
                  v-for="milestone in milestones"
                  :key="milestone"
                  class="xp-badge tw:flex tw:min-w-0 tw:flex-col tw:items-center tw:justify-start tw:rounded-xl tw:border tw:p-2.5 tw:text-center tw:sm:p-3"
                  :class="milestone <= progress.level ? 'xp-earned' : 'xp-locked'"
                >
                  <LevelBadge
                    v-if="milestone <= progress.level && artwork[milestone]"
                    :artwork="artwork[milestone]!"
                    :earned="true"
                  />
                  <MysteryLevelBadge v-else />
                  <p
                    v-if="milestone <= progress.level && artwork[milestone]"
                    class="xp-badge-name tw:mt-1 tw:w-full tw:break-words tw:text-sm tw:font-bold tw:leading-tight tw:mb-0"
                  >
                    {{ t('progression.badges.' + artwork[milestone]!.name) }}
                  </p>
                  <p class="mm-muted tw:mt-1 tw:text-xs tw:tabular-nums tw:mb-0">
                    {{ t('progression.level', { level: levelNumber(milestone) }) }}
                  </p>
                  <span
                    :class="milestone <= progress.level ? 'xp-success' : 'mm-muted'"
                    class="tw:mt-1.5 tw:flex tw:items-center tw:gap-1 tw:text-[.65rem] tw:font-semibold"
                  >
                    <svg
                      v-if="milestone <= progress.level"
                      viewBox="0 0 16 16"
                      class="tw:h-3 tw:w-3"
                      aria-hidden="true"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="2"
                    >
                      <path d="m3 8 3 3 7-7" />
                    </svg>
                    <svg
                      v-else
                      viewBox="0 0 16 16"
                      class="tw:h-3 tw:w-3"
                      aria-hidden="true"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.5"
                    >
                      <rect x="4" y="7" width="8" height="7" rx="1.5" />
                      <path d="M5.5 7V4a2.5 2.5 0 0 1 5 0v3" />
                    </svg>
                    {{
                      milestone <= progress.level
                        ? t('progression.earned')
                        : t('progression.locked')
                    }}
                  </span>
                </li>
              </ul>
            </section>
            <section class="tw:relative tw:mt-7" aria-labelledby="xp-achievements-heading">
              <h3
                id="xp-achievements-heading"
                class="tw:text-lg tw:font-bold tw:tracking-tight tw:mb-0 tw:mt-0"
              >
                {{ t('progression.achievements') }}
              </h3>
              <p class="mm-muted tw:mt-1 tw:text-sm tw:mb-0">
                {{ t('progression.achievementsSubtitle') }}
              </p>
              <div
                class="xp-legacy tw:mt-3 tw:flex tw:max-w-xl tw:items-center tw:gap-3 tw:rounded-xl tw:border tw:p-4 tw:sm:gap-5"
                :class="progress.legacy_badge ? 'xp-earned' : 'xp-locked'"
              >
                <LegacyMedal v-if="progress.legacy_badge" :earned="true" class="xp-legacy-art" />
                <MysteryLevelBadge v-else class="tw:w-[92px]! tw:shrink-0" />
                <div class="tw:min-w-0">
                  <template v-if="progress.legacy_badge">
                    <p
                      class="tw:text-xs tw:font-bold tw:uppercase tw:tracking-[.1em] xp-medal-accent tw:mb-0 tw:mt-0"
                    >
                      {{ t('progression.rareAchievement') }}
                    </p>
                    <p class="tw:mt-1 tw:text-xl tw:font-extrabold tw:tracking-tight tw:mb-0">
                      {{ t('progression.legacy') }}
                    </p>
                    <p class="mm-muted tw:mt-1 tw:text-sm tw:mb-0">
                      {{ t('progression.legacyDescription') }}
                    </p>
                  </template>
                  <p
                    class="tw:mt-2 tw:text-xs tw:font-bold tw:mb-0"
                    :class="progress.legacy_badge ? 'xp-success' : 'mm-muted'"
                  >
                    {{ progress.legacy_badge ? t('progression.earned') : t('progression.locked') }}
                  </p>
                </div>
              </div>
            </section>
          </div>
        </div>
      </section>
    </template>
  </section>
</template>

<style scoped>
.xp-accent {
  color: #d8c5ff;
}
.xp-success {
  color: #a7f3d0;
}
.xp-medal-accent {
  color: #f4ca7f;
}
:global(:root[data-theme='light'] .xp-accent) {
  color: #6541ad;
}
:global(:root[data-theme='light'] .xp-success) {
  color: #166448;
}
:global(:root[data-theme='light'] .xp-medal-accent) {
  color: #815311;
}
.xp-profile {
  padding: clamp(1rem, 2.5vw, 1.75rem);
}

.xp-fill {
  box-shadow:
    inset 0 1px 1px rgb(255 255 255 / 0.36),
    0 0 12px rgb(139 92 246 / 0.32);
}
.xp-fill::after {
  content: '';
  position: absolute;
  inset: 2px 2px 50%;
  border-radius: inherit;
  background: linear-gradient(to bottom, rgb(255 255 255 / 0.48), transparent);
}
.xp-ticks {
  background: repeating-linear-gradient(
    to right,
    transparent 0 calc(10% - 1px),
    rgb(255 255 255 / 0.19) calc(10% - 1px) 10%
  );
}
.xp-gallery-toggle {
  display: flex;
  width: 100%;
  min-height: 64px;
  align-items: center;
  gap: 0.75rem;
  border: 1px solid var(--mm-border);
  border-radius: 1rem;
  background: var(--mm-glass, var(--mm-surface));
  padding: 0.85rem 1rem;
  color: inherit;
  text-align: start;
  cursor: pointer;
}
.xp-gallery-toggle:hover {
  border-color: color-mix(in srgb, #8b5cf6 65%, var(--mm-border));
}
.xp-gallery-toggle:focus-visible {
  outline: 2px solid #8b5cf6;
  outline-offset: 3px;
}
.xp-gallery-toggle-copy {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 0.25rem;
}
.xp-gallery-toggle-copy strong {
  font-size: 0.95rem;
  font-weight: 750;
  line-height: 1.25;
}
.xp-gallery-toggle-copy .mm-muted {
  font-size: 0.75rem;
  font-weight: 400;
  line-height: 1.4;
}
.xp-gallery-count {
  font-size: 0.75rem;
  font-weight: 700;
  white-space: nowrap;
}
.xp-gallery-chevron {
  width: 20px;
  height: 20px;
  flex: 0 0 auto;
}
.xp-gallery-chevron-open {
  transform: rotate(180deg);
}
.xp-badge,
.xp-legacy {
  border-color: var(--mm-border);
  background: var(--mm-glass, var(--mm-surface));
}
.xp-earned {
  border-color: color-mix(in srgb, #b88e47 34%, var(--mm-border));
  background:
    linear-gradient(145deg, rgb(210 168 84 / 0.13), transparent 65%),
    var(--mm-glass, var(--mm-surface));
}
.xp-locked {
  background: color-mix(in srgb, var(--mm-glass, var(--mm-surface)) 55%, transparent);
}
</style>
