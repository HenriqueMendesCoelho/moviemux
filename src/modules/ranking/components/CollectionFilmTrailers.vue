<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import MovieYoutubeTrailerIframe from '~/modules/movie/components/MovieYoutubeTrailerIframe.vue';
import type { LibraryDetail } from '../utils/collectionLibraryContract';
defineProps<{ detail: LibraryDetail }>();
const { t } = useI18n();
</script>
<template>
  <section v-if="detail.portuguese_url_trailer || detail.english_url_trailer" class="mm-trailers">
    <h2>{{ t('catalog.movie.trailers') }}</h2>
    <div class="mm-trailers-grid">
      <div v-if="detail.portuguese_url_trailer">
        <h3>{{ t('catalog.movie.dubbed') }}</h3>
        <MovieYoutubeTrailerIframe :url="detail.portuguese_url_trailer" width="100%" />
      </div>
      <div v-if="detail.english_url_trailer">
        <h3>{{ t('catalog.movie.subtitled') }}</h3>
        <MovieYoutubeTrailerIframe :url="detail.english_url_trailer" width="100%" />
      </div>
    </div>
  </section>
</template>
<style scoped>
.mm-trailers {
  margin-top: 3rem;
}
.mm-trailers-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
  gap: 1.5rem;
}
.mm-trailers h3 {
  font-size: 0.9rem;
  margin: 1rem 0;
  opacity: 0.7;
}
</style>
