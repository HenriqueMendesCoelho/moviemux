import { afterEach, expect, test, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { loadBadgeArtwork } from '../../src/modules/progression/utils/badgeArtwork';
import { milestones } from '../../src/modules/progression/utils/progressionContract';
import { isPublicGeneratedPrecacheUrl } from '../../src/core/pwa/PrecachePrivacy';

const asset = (level: number) =>
  JSON.parse(readFileSync(`public/level-badge-art/${level}.json`, 'utf8'));
afterEach(() => vi.unstubAllGlobals());

test('only known level thresholds can cause exact same-origin lazy asset requests', async () => {
  const fetcher = vi.fn().mockResolvedValue({ ok: true, json: async () => asset(10) });
  vi.stubGlobal('fetch', fetcher);
  for (const value of [0, 11, 101, 1001, -1, NaN, '10' as unknown as number]) {
    expect(await loadBadgeArtwork(value)).toBeUndefined();
  }
  expect(fetcher).not.toHaveBeenCalled();
  expect(await loadBadgeArtwork(10)).toEqual(asset(10));
  expect(fetcher).toHaveBeenCalledWith('/level-badge-art/10.json', {
    credentials: 'omit',
    redirect: 'error',
  });
  expect(fetcher).toHaveBeenCalledOnce();
});

test('bad or mismatched art is discarded and retry remains possible', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ...asset(20), milestone: 30 }) })
    .mockResolvedValueOnce({ ok: true, json: async () => ({ ...asset(20), motif: '<svg />' }) })
    .mockResolvedValueOnce({ ok: true, json: async () => asset(20) });
  vi.stubGlobal('fetch', fetcher);
  expect(await loadBadgeArtwork(20)).toBeUndefined();
  expect(await loadBadgeArtwork(20)).toBeUndefined();
  expect(await loadBadgeArtwork(20)).toEqual(asset(20));
  expect(fetcher).toHaveBeenCalledTimes(3);
});

test('all original artwork records are distinct and excluded from PWA precache', () => {
  const all = milestones.map(asset);
  expect(all.map((item) => item.milestone)).toEqual(milestones);
  expect(new Set(all.map((item) => item.motif)).size).toBe(19);
  for (const level of milestones)
    expect(isPublicGeneratedPrecacheUrl(`level-badge-art/${level}.json`)).toBe(false);
});
