import { expect, test, vi } from 'vitest';
import {
  isPublicGeneratedPrecacheUrl,
  removeObsoleteOfflineAlias,
} from '../../src/core/pwa/PrecachePrivacy';

test('generated manifest allows only static files and the known Nuxt build metadata', () => {
  for (const url of [
    '_nuxt/abc123.js',
    '/icons/icon-192x192.png',
    '_nuxt/builds/latest.json',
    '_nuxt/builds/meta/c76f8465-6ce5-4f8c-ba6c-2690c258f6d1.json',
  ])
    expect(isPublicGeneratedPrecacheUrl(url)).toBe(true);
  for (const url of [
    'offline',
    'offline.html',
    '/offline.html',
    '/profile',
    '/api/user',
    '/movies/collections',
    '_nuxt/builds/private.json',
    '/_payload.json',
    'https://outside.invalid/asset.js',
    '//outside.invalid/picture.png',
    'asset.js?account=fixture',
    '../scope.js',
    'a%2Fb.js',
  ])
    expect(isPublicGeneratedPrecacheUrl(url)).toBe(false);
});

test('cleanup removes only the obsolete same-origin alias in this exact Workbox scope', async () => {
  const scope = 'https://example.invalid/';
  const name = 'workbox-precache-v2-' + scope;
  const deleted = vi.fn().mockResolvedValue(true);
  const storage = {
    keys: vi
      .fn()
      .mockResolvedValue([name, 'unrelated-cache', 'workbox-precache-v2-https://other.invalid/']),
    open: vi.fn().mockResolvedValue({
      keys: vi
        .fn()
        .mockResolvedValue([
          { url: scope + 'offline?__WB_REVISION__=obsolete-fixture' },
          { url: scope + 'offline.html?__WB_REVISION__=current' },
          { url: scope + '_nuxt/script.js' },
          { url: 'https://other.invalid/offline' },
        ]),
      delete: deleted,
    }),
  };
  await removeObsoleteOfflineAlias(storage, scope);
  expect(storage.open).toHaveBeenCalledExactlyOnceWith(name);
  expect(deleted).toHaveBeenCalledExactlyOnceWith(
    scope + 'offline?__WB_REVISION__=obsolete-fixture',
  );
});
