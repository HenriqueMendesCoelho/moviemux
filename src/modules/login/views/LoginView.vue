<template>
  <main
    class="mm-welcome"
    @pointermove="ambientBackground?.onPointerMove($event)"
    @pointerleave="ambientBackground?.onPointerLeave()"
    @focusin="ambientBackground?.onFocusIn($event)"
    @focusout="ambientBackground?.onFocusOut($event)"
  >
    <LoginAmbientBackground ref="ambientBackground" />
    <div class="mm-welcome-content">
      <section class="mm-welcome-story">
        <router-link to="/" class="mm-brand" :aria-label="t('account.homeLink')"
          ><img src="../../../assets/logo.webp" alt="Movie Mux" width="120" height="120"
        /></router-link>
        <p class="mm-eyebrow">{{ t('account.movieLovers') }}</p>
        <h1>
          {{ t('account.greatStories') }}<br /><span>{{ t('account.yourPerspective') }}</span>
        </h1>
        <p>
          {{ t('account.welcomeIntro') }}
        </p>
        <div class="mm-welcome-tags">
          <span>{{ t('account.discover') }}</span
          ><span>{{ t('account.rate') }}</span
          ><span>{{ t('account.share') }}</span>
        </div>
        <small>Powered by Kronus Platform</small>
      </section>
      <section class="mm-welcome-form">
        <SpotlightCard class="mm-login-spotlight"><LoginForm v-model="tab" /></SpotlightCard>
      </section>
    </div>
    <footer class="mm-welcome-footer">
      <NecessaryCookieNotice />
      <TmdbCredits />
    </footer>
  </main>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n';
import { movieSynopsis } from 'src/core/i18n/movieSynopsis';
const { t, locale } = useI18n();
import { computed, onMounted, ref } from 'vue';
import { useAsyncData, useHead, useRoute, useRouter, useRuntimeConfig } from '#imports';
import { useUserStore } from 'src/core/stores/UserStore';
import KitService from 'src/core/services/KitService';
import { safeReturnPath } from '../utils/AccountUtils';
import { useLegacyBoardAvailable } from '~/core/useLegacyBoardAvailable';
import LoginForm from '../components/LoginForm.vue';
import LoginAmbientBackground from '../components/LoginAmbientBackground.vue';
import NecessaryCookieNotice from '../components/NecessaryCookieNotice.vue';
import TmdbCredits from '../components/TmdbCredits.vue';
import SpotlightCard from 'src/core/components/vue-bits/SpotlightCard.vue';
const ambientBackground = ref<InstanceType<typeof LoginAmbientBackground>>();
const tab = ref('login');
const route = useRoute();
const router = useRouter();
const store = useUserStore();
const legacyBoardAvailable = useLegacyBoardAvailable();
const config = useRuntimeConfig();
const sharedMovieId = computed(() => {
  const from = typeof route.query.from === 'string' ? route.query.from : '';
  return Number(from.match(/discover\?movie=(\d+)/)?.[1]) || 0;
});
const { data: movie } = await useAsyncData(
  `login-share-${sharedMovieId.value}`,
  async () => {
    if (!sharedMovieId.value) return null;
    try {
      return await KitService.info({ tmdb_id: sharedMovieId.value });
    } catch {
      return null;
    }
  },
  { watch: [sharedMovieId] },
);
useHead(() => {
  const title = movie.value?.title
    ? t('account.sharedMovieTitle', { title: movie.value.title })
    : 'Movie Mux';
  const description = movieSynopsis(movie.value, locale.value) || t('account.metaDescription');
  const image = movie.value?.url_image
    ? `${String(config.public.tmdbImageBase).replace(/\/$/, '')}/w342${movie.value.url_image}`
    : 'https://img.moviemux.com/04VfS86K-_pAcjgaBHKzinmNiUp0gSD3VyuP0wjm/moviemux/MovieMux.webp';
  return {
    title,
    meta: [
      { name: 'description', content: description },
      { property: 'og:title', content: title },
      { property: 'og:description', content: description },
      { property: 'og:image', content: image },
      { name: 'twitter:title', content: title },
      { name: 'twitter:description', content: description },
      { name: 'twitter:image', content: image },
    ],
  };
});
onMounted(async () => {
  if (store.user.isLoged)
    await router.replace(safeReturnPath(route.query.from, legacyBoardAvailable));
});
</script>
<style scoped>
.mm-welcome {
  position: relative;
  isolation: isolate;
  min-height: 100dvh;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: clamp(1.25rem, 3.5vw, 3.5rem);
  background:
    radial-gradient(
      ellipse at 15% 20%,
      var(--mm-ambient-teal, color-mix(in srgb, var(--mm-accent, #00f6ff) 12%, transparent)),
      transparent 55%
    ),
    radial-gradient(ellipse at 92% 12%, var(--mm-ambient-blue, transparent), transparent 48%),
    var(--mm-bg);
}
.mm-welcome-content,
.mm-welcome-footer {
  position: relative;
  z-index: 1;
}
.mm-welcome-content {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(340px, 470px);
  align-items: center;
  gap: clamp(2rem, 5vw, 5rem);
  width: 100%;
  max-width: 1180px;
  margin-inline: auto;
}
.mm-brand {
  display: inline-block;
  letter-spacing: 0.2em;
  font-weight: 900;
  font-size: 1.4rem;
  margin-bottom: 1.5rem;
  color: inherit;
  text-decoration: none;
}
.mm-brand img {
  display: block;
  width: clamp(76px, 9vw, 106px);
  height: auto;
  border-radius: 28%;
  box-shadow: 0 12px 36px color-mix(in srgb, var(--mm-accent, #00f6ff) 15%, transparent);
}
.mm-welcome-story h1 {
  font-size: clamp(2.45rem, 4.5vw, 4.5rem);
  line-height: 1.08;
  letter-spacing: -0.055em;
  margin: 1.2rem 0;
}
.mm-welcome-story h1 span {
  color: var(--mm-accent-text, #00f6ff);
}
.mm-welcome-story > p {
  max-width: 32rem;
  line-height: 1.7;
  color: var(--mm-muted);
}
.mm-welcome-story small {
  color: var(--mm-muted);
}
.mm-welcome-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 0.7rem;
  margin: 1.5rem 0 2rem;
}
.mm-welcome-tags span {
  border: 1px solid var(--mm-border);
  padding: 0.55rem 0.85rem;
  font-size: 0.82rem;
  font-weight: 600;
  background: var(--mm-glass, var(--mm-surface));
  color: var(--mm-link);
  border-radius: 2rem;
}
.mm-login-spotlight {
  width: 100%;
  max-width: 470px;
}
.mm-welcome-form {
  display: flex;
  justify-content: center;
}
.mm-welcome-footer {
  width: 100%;
  max-width: 1180px;
  margin: 1.75rem auto 0;
  display: grid;
  gap: 0.8rem;
  font-size: 0.8rem;
  padding-top: 1rem;
  border-top: 1px solid var(--mm-border);
  color: var(--mm-muted);
}
.mm-welcome-footer img {
  width: 90px;
}
@media (max-width: 900px) {
  .mm-welcome {
    justify-content: flex-start;
  }
  .mm-welcome-content {
    grid-template-columns: minmax(0, 1fr);
    gap: 1.25rem;
    max-width: 470px;
  }
  .mm-welcome-footer {
    max-width: 470px;
  }
  .mm-brand {
    margin-bottom: 0;
  }
  .mm-brand img {
    width: 64px;
  }
  .mm-welcome-story {
    text-align: center;
  }
  .mm-welcome-story > p:not(.mm-eyebrow) {
    display: none;
  }
  .mm-welcome-story small,
  .mm-welcome-tags {
    display: none;
  }
  .mm-welcome-story .mm-eyebrow {
    margin: 0.75rem 0 0;
  }
  .mm-welcome-story h1 {
    font-size: clamp(1.6rem, 5vw, 2rem);
    letter-spacing: -0.035em;
    margin: 0.45rem 0 0;
    line-height: 1.15;
  }
}
</style>
