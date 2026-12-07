<script setup lang="ts">
import AccountAvatar from '~/core/components/AccountAvatar.vue';
import AccountIdentityBadges from '~/modules/progression/components/AccountIdentityBadges.vue';
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import KitService from '~/core/services/KitService';
import { useUserStore } from '~/core/stores/UserStore';
import { useI18n } from 'vue-i18n';
import { movieSynopsis } from 'src/core/i18n/movieSynopsis';
import { useRuntimeConfig } from '#imports';
import BaseIcon from '~/core/components/BaseIcon.vue';
import { fullReleaseDate, tmdbPosterSrcset } from '~/modules/movie/utils/MovieStateUtils';
import { entryTitle } from '../services/RankingCatalogService';
import { collectionPoster } from '../utils/collectionPoster';
import type { LibraryDetail } from '../utils/collectionLibraryContract';
const props = defineProps<{ detail: LibraryDetail }>();
const { t, n, te, locale } = useI18n();
const base = String(useRuntimeConfig().public.tmdbImageBase || '');
const film = computed(() => props.detail.film);
const synopsis = computed(() => movieSynopsis(props.detail, locale.value));
const addedDate = computed(() => {
  const date = new Date(film.value.created_at);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(
        date,
      )
    : '';
});
const poster = computed(() => collectionPoster(film.value.url_image, base, 'w500'));
const backdrop = ref('');
const user = useUserStore();
let generation = 0,
  mounted = false;
async function readBackdrop() {
  const scope = ++generation;
  backdrop.value = '';
  const id = film.value.tmdb_id;
  if (!mounted || !id || !user.user.isLoged) return;
  try {
    const summary = await KitService.summary({ tmdb_id: id });
    if (scope === generation && summary.tmdb_id === id && typeof summary.backdrop_path === 'string')
      backdrop.value = collectionPoster(summary.backdrop_path, base, 'w1280');
  } catch {
    /* optional metadata; preserve poster fallback */
  }
}
onMounted(() => {
  mounted = true;
  void readBackdrop();
});
watch(
  [() => film.value.tmdb_id, () => user.user.generation, () => user.user.isLoged],
  readBackdrop,
  { flush: 'sync' },
);
onBeforeUnmount(() => {
  generation++;
  mounted = false;
});

const title = computed(() => entryTitle(film.value, locale.value, t('rankingDetail.untitled')));
const alternatives = computed(() => [
  ...new Set(
    [film.value.original_title, film.value.english_title, film.value.portuguese_title].filter(
      (value): value is string => Boolean(value && value !== title.value),
    ),
  ),
]);
const addedBy = computed(() => {
  const code = props.detail.added_by_public_code;
  if (props.detail.added_by_deleted && code) return t('rankingDetail.deletedReviewer', { code });
  return (
    props.detail.added_by_display_name ||
    (code ? t('rankingDetail.anonymousReviewer', { code }) : '')
  );
});
const release = computed(() =>
  fullReleaseDate(
    film.value.release_date ? new Date(film.value.release_date + 'T12:00:00') : undefined,
    locale.value,
    t('catalog.movie.unknownDate'),
  ),
);
const runtime = computed(() =>
  film.value.runtime
    ? t(film.value.runtime % 60 ? 'catalog.movie.runtimeText' : 'catalog.movie.runtimeHours', {
        hours: n(Math.floor(film.value.runtime / 60)),
        minutes: n(film.value.runtime % 60),
      })
    : '',
);
const imdb = computed(() =>
  props.detail.imdb_id && /^tt\d{5,12}$/.test(props.detail.imdb_id) ? props.detail.imdb_id : null,
);
</script>
<template>
  <section class="mm-movie-readonly mm-movie-editor">
    <img
      v-if="backdrop || poster"
      :src="backdrop || poster"
      :class="{ 'mm-provider-backdrop': backdrop }"
      class="mm-movie-atmosphere"
      alt=""
      aria-hidden="true"
      @error="backdrop = ''"
    />
    <aside class="mm-movie-art">
      <img
        v-if="poster"
        :src="poster"
        :srcset="tmdbPosterSrcset(base, poster)"
        sizes="(max-width: 900px) 120px, 280px"
        :alt="title"
        class="mm-poster"
      />
      <div v-else class="mm-poster mm-poster-empty">{{ t('catalog.movie.yourNextMovie') }}</div>
    </aside>
    <div class="mm-movie-content">
      <header class="mm-movie-heading">
        <p class="mm-eyebrow">
          {{ release }} <template v-if="runtime">· {{ runtime }}</template>
        </p>
        <h1 tabindex="-1">{{ title }}</h1>
        <p v-if="alternatives.length" class="mm-muted">{{ alternatives.join(' · ') }}</p>
      </header>
      <div class="mm-genre-tags">
        <span v-for="genre in detail.genres" :key="genre.id" class="mm-badge">{{
          genre.tmdb_id && te('catalog.genre.' + genre.tmdb_id)
            ? t('catalog.genre.' + genre.tmdb_id)
            : genre.name
        }}</span>
      </div>
      <p v-if="synopsis" class="mm-synopsis">{{ synopsis }}</p>
      <p v-if="detail.director">
        <span class="mm-muted">{{ t('catalog.movie.directing') }}</span> {{ detail.director }}
      </p>
      <p v-if="addedBy" class="mm-muted">
        <AccountAvatar
          v-if="detail.added_by_display_name && !detail.added_by_deleted"
          class="mm-inline-avatar"
          :name="addedBy"
          :avatar-url="detail.added_by_avatar_url"
        />
        {{ t('rankingDetail.addedBy', { name: addedBy }) }}
        <AccountIdentityBadges
          v-if="detail.added_by_display_name && !detail.added_by_deleted"
          :badge="detail.added_by_progression_badge"
        />
      </p>
      <details v-if="addedDate" class="mm-context-info">
        <summary>{{ t('rankingDetail.collectionFilmInfo') }}</summary>
        <p>
          <span class="mm-muted">{{ t('rankingDetail.addedAt') }}</span>
          <time :datetime="film.created_at">{{ addedDate }}</time>
        </p>
      </details>
      <div v-if="$slots.actions || film.tmdb_id || imdb" class="mm-movie-links">
        <slot name="actions" />
        <a
          v-if="film.tmdb_id && film.tmdb_id > 0"
          :href="'https://www.themoviedb.org/movie/' + film.tmdb_id"
          target="_blank"
          rel="noopener noreferrer"
          class="mm-button"
          >TMDB <BaseIcon name="arrow" /></a
        ><a
          v-if="imdb"
          :href="'https://www.imdb.com/title/' + imdb"
          target="_blank"
          rel="noopener noreferrer"
          class="mm-button"
          >IMDb <BaseIcon name="arrow"
        /></a>
      </div>
    </div>
  </section>
</template>
<style scoped>
.mm-movie-editor {
  position: relative;
  isolation: isolate;
  overflow: hidden;
  padding: clamp(12px, 3vw, 24px);
  border-radius: 20px;
  background: var(--mm-surface);
  border: 1px solid var(--mm-border);
  display: grid;
  grid-template-columns: minmax(180px, 280px) minmax(0, 1fr);
  gap: clamp(1.5rem, 3vw, 2.5rem);
  align-items: start;
  margin-top: 1rem;
}
.mm-movie-atmosphere {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  filter: blur(32px);
  opacity: 0.1;
  z-index: -1;
  pointer-events: none;
}
.mm-movie-atmosphere.mm-provider-backdrop {
  filter: none;
  opacity: 0.2;
  mask-image: linear-gradient(to bottom, black, transparent 90%);
}
.mm-movie-art {
  width: 100%;
  min-width: 0;
}
.mm-poster {
  display: block;
  width: 100%;
  aspect-ratio: 2/3;
  object-fit: cover;
  border-radius: 16px;
  background: var(--mm-raised);
}
.mm-poster-empty {
  display: grid;
  place-items: center;
  text-align: center;
  padding: 12px;
}
.mm-context-info {
  border: 1px solid var(--mm-border);
  border-radius: 10px;
  margin-top: 16px;
  padding: 0 12px;
  max-width: 100%;
}
.mm-context-info summary {
  min-height: 44px;
  display: flex;
  align-items: center;
  color: var(--mm-link);
  cursor: pointer;
}
.mm-context-info p {
  margin: 0 0 12px;
}
.mm-movie-content {
  min-width: 0;
}
.mm-movie-heading h1 {
  font-size: clamp(2rem, 4vw, 3.4rem);
  margin: 0 0 12px;
  overflow-wrap: anywhere;
}
.mm-movie-heading .mm-eyebrow {
  margin-bottom: 10px;
}
.mm-genre-tags,
.mm-movie-links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 18px 0;
}
.mm-movie-links > :deep(.mm-button) {
  min-height: 44px;
  max-width: 100%;
  white-space: nowrap;
}
.mm-synopsis {
  max-width: 70ch;
  line-height: 1.75;
  white-space: pre-wrap;
}
@media (max-width: 900px) {
  .mm-movie-editor {
    position: relative;
    isolation: isolate;
    overflow: hidden;
    padding: clamp(12px, 3vw, 24px);
    border-radius: 20px;
    background: var(--mm-surface);
    border: 1px solid var(--mm-border);
    grid-template-columns: minmax(90px, 120px) minmax(0, 1fr);
    gap: 12px;
  }
  .mm-movie-heading h1 {
    font-size: 1.6rem;
  }
  .mm-movie-heading .mm-eyebrow {
    font-size: 0.75rem;
  }
  .mm-movie-content {
    display: contents;
  }
  .mm-movie-content > p,
  .mm-context-info,
  .mm-genre-tags,
  .mm-movie-links {
    margin: 0;
  }
  .mm-genre-tags,
  .mm-movie-links {
    padding-block: 2px;
  }
  .mm-movie-heading {
    align-self: center;
  }
  .mm-genre-tags,
  .mm-synopsis,
  .mm-movie-links,
  .mm-context-info,
  .mm-movie-editor > p,
  .mm-movie-content > p {
    grid-column: 1/-1;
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
