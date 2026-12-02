import { describe, expect, it } from 'vitest';
import { coverCropGeometry, initialCoverCrop } from '../../src/core/media-cover/crop';
import {
  coverState,
  coverPath,
  publicCoverPath,
  validCoverJpeg,
  COVER_OUTPUT_LIMIT,
  validCoverFile,
} from '../../src/core/media-cover/contract';
import {
  ROSTER_CAPABILITIES,
  rosterCapabilities,
} from '../../src/modules/ranking/utils/memberRosterContract';

const id = '00000000-0000-4000-8000-000000000001';
describe('collection and watchlist covers', () => {
  it('preserves exact 16:9 framing for landscape, portrait and zoom', () => {
    for (const [width, height] of [
      [320, 1200],
      [1600, 640],
      [960, 540],
    ] as const) {
      for (const zoom of [1, 1.5, 3]) {
        for (const x of [-1, 0, 1]) {
          for (const y of [-1, 0, 1]) {
            const g = coverCropGeometry(width, height, { ...initialCoverCrop(), zoom, x, y });
            expect(g.width / g.height).toBeCloseTo(16 / 9);
            expect(g.x).toBeGreaterThanOrEqual(0);
            expect(g.y).toBeGreaterThanOrEqual(0);
            expect(g.x + g.width).toBeLessThanOrEqual(width + 1e-8);
            expect(g.y + g.height).toBeLessThanOrEqual(height + 1e-8);
          }
        }
      }
    }
  });
  it('strictly caps the cover response and rejects invalid media', () => {
    const valid = new Uint8Array(COVER_OUTPUT_LIMIT);
    valid.set([255, 216, 255]);
    valid.set([255, 217], valid.length - 2);
    expect(validCoverJpeg(valid)).toBe(true);
    const invalid = new Uint8Array(COVER_OUTPUT_LIMIT + 1);
    invalid.set(valid);
    expect(validCoverJpeg(invalid)).toBe(false);
    expect(validCoverJpeg(new Uint8Array([255, 216, 255, 0]))).toBe(false);
    expect(validCoverFile({ name: 'file.svg', size: 10, type: 'image/svg+xml' })).toEqual({
      error: 'type',
    });
    expect(validCoverFile({ name: 'cover.png', size: 1_000_001, type: 'image/png' })).toEqual({
      error: 'size',
    });
  });
  it('does not accept enabled/disabled state with unintended fields or paths', () => {
    expect(coverState({ enabled: true, editable: false, version: id })).toEqual({
      enabled: true,
      editable: false,
      version: id,
    });
    expect(coverState({ enabled: false, editable: true, version: null })).toBeUndefined();
    expect(
      coverState({ enabled: true, editable: true, version: 'https://external.invalid/' }),
    ).toBeUndefined();
    expect(
      coverState({ enabled: true, editable: true, version: null, secret: 'test' }),
    ).toBeUndefined();
    expect(coverPath('collection', id, true)).toBe('/media-cover/collection/' + id + '/image');
    expect(coverPath('watchlist', id)).toBe('/media-cover/watchlist/' + id);
    expect(publicCoverPath(id, 'token')).toBe('/public/media-cover/shared/image');
  });
  it('adds only the explicit granular edit-cover permission', () => {
    expect(ROSTER_CAPABILITIES).toContain('EDIT_COVER');
    expect(rosterCapabilities(['READ', 'EDIT_COVER'])).toEqual(['READ', 'EDIT_COVER']);
    expect(rosterCapabilities(['UPDATE_ANYTHING'])).toBeUndefined();
  });
});
