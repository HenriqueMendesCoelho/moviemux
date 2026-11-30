<script setup lang="ts">
import { computed, onBeforeUnmount, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { loadBadgeArtwork, type BadgeArtwork } from '../utils/badgeArtwork';
import type { BadgeProjection } from '../utils/badgeProjection';
import LevelBadge from './LevelBadge.vue';
import LegacyMedal from './LegacyMedal.vue';

const props = defineProps<{ badge?: BadgeProjection | null }>();
const { t } = useI18n();
const level = shallowRef<BadgeArtwork>();
let generation = 0;
watch(
  () => props.badge?.highest_level_badge,
  async (milestone) => {
    const started = ++generation;
    level.value = undefined;
    if (!import.meta.client || milestone === null || milestone === undefined) return;
    try {
      const artwork = await loadBadgeArtwork(milestone);
      if (started === generation && artwork?.milestone === milestone) level.value = artwork;
    } catch {
      // Unavailable artwork is not an earned projection; leave the badge absent.
    }
  },
  { immediate: true, flush: 'sync' },
);
onBeforeUnmount(() => generation++);
const levelLabel = computed(() =>
  level.value
    ? t('progression.level', { level: level.value.milestone }) +
      ' · ' +
      t('progression.badges.' + level.value.name)
    : '',
);
</script>

<template>
  <span v-if="level || badge?.legacy_badge === true" class="mm-identity-badges">
    <span
      v-if="level"
      class="mm-identity-badge-art"
      role="img"
      :aria-label="levelLabel"
      :title="levelLabel"
    >
      <LevelBadge :artwork="level" :earned="true" />
    </span>
    <span
      v-if="badge?.legacy_badge === true"
      class="mm-identity-badge-art"
      role="img"
      :aria-label="t('progression.legacy')"
      :title="t('progression.legacyDescription')"
    >
      <LegacyMedal :earned="true" />
    </span>
  </span>
</template>

<style scoped>
.mm-identity-badges {
  display: inline-flex;
  align-items: center;
  vertical-align: middle;
  gap: 0.2rem;
  flex-shrink: 0;
  max-width: 100%;
}
.mm-identity-badge-art {
  display: inline-grid;
  place-items: center;
  width: 1.45rem;
  height: 1.65rem;
  flex: 0 0 auto;
}
.mm-identity-badge-art :deep(svg) {
  width: 100% !important;
  height: 100%;
  max-width: 100%;
  filter: none;
}
</style>
