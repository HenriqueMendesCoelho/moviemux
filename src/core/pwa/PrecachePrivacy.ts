/** Build-time allowlist: HTML is supplied as one explicit versioned static receipt. */
export function isPublicGeneratedPrecacheUrl(raw: string): boolean {
  if (!raw || raw.startsWith('//') || /[?#:%\\]/.test(raw) || raw.split('/').includes('..'))
    return false;
  const path = raw.replace(/^\//, '');
  // Nuxt's default manifest transform preserves immutable build metadata and
  // assigns the changing latest.json descriptor its content revision.
  if (/^_nuxt\/builds\/(?:latest\.json|meta\/[a-zA-Z0-9-]+\.json)$/.test(path)) return true;
  return /\.(?:js|css|png|svg|webp|ico|woff2)$/i.test(path);
}
type Storage = {
  keys(): Promise<string[]>;
  open(name: string): Promise<{
    keys(): Promise<readonly { url: string }[]>;
    delete(url: string): Promise<boolean>;
  }>;
};
/** Remove only the historic extensionless alias from this app's Workbox cache.
 * Never read cached response bodies, enumerate other origins, or delete whole caches.
 */
export async function removeObsoleteOfflineAlias(storage: Storage, scope: string): Promise<void> {
  const root = new URL(scope);
  if (root.protocol !== 'https:' && root.protocol !== 'http:') return;
  const obsolete = new URL('offline', root);
  const suffix = '-' + root.href;
  for (const name of await storage.keys()) {
    if (!/^workbox-precache-v\d+-/.test(name) || !name.endsWith(suffix)) continue;
    const cache = await storage.open(name);
    for (const request of await cache.keys()) {
      const url = new URL(request.url);
      if (url.origin === obsolete.origin && url.pathname === obsolete.pathname)
        await cache.delete(request.url);
    }
  }
}
