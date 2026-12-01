import { isTvEnabled, isTvPage } from '~/core/tv-availability';

export default defineNuxtRouteMiddleware((to) => {
  if (!isTvPage(to) || isTvEnabled(useRuntimeConfig().public.tvEnabled)) return;
  if (import.meta.server) useResponseHeader('cache-control').value = 'no-store, private';
  return abortNavigation(createError({ statusCode: 404, statusMessage: 'TV unavailable' }));
});
