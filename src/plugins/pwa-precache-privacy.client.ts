import { removeObsoleteOfflineAlias } from '~/core/pwa/PrecachePrivacy';

export default defineNuxtPlugin(() => {
  // New application code can remove the obsolete alias even while the previous
  // worker is awaiting the user's ordinary update prompt. New worker activation
  // independently cleans obsolete precache entries; offline.html stays intact.
  if ('caches' in window)
    void removeObsoleteOfflineAlias(window.caches, new URL('/', window.location.origin).href).catch(
      () => {
        // Storage may be unavailable in a restricted browser. Worker activation
        // also performs cleanup; never affect app/session initialization.
      },
    );
});
