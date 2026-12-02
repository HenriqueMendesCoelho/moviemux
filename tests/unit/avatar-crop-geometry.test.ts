import { expect, test } from 'vitest';
import { cropGeometry, defaultAvatarCrop } from '../../src/modules/profile/avatar/preview';

test('default crop centers landscape and portrait', () => {
  expect(cropGeometry(600, 300, defaultAvatarCrop())).toEqual({ x: 150, y: 0, size: 300 });
  expect(cropGeometry(300, 600, defaultAvatarCrop())).toEqual({ x: 0, y: 150, size: 300 });
});
test('zoom and pan stay inside every source edge even when inputs exceed bounds', () => {
  for (const [width, height] of [
    [600, 300],
    [300, 600],
    [400, 400],
  ]) {
    for (const zoom of [1, 1.5, 3, 20]) {
      for (const x of [-10, -1, 0, 1, 10]) {
        for (const y of [-10, -1, 0, 1, 10]) {
          const result = cropGeometry(width!, height!, { zoom, x, y });
          expect(result.x).toBeGreaterThanOrEqual(0);
          expect(result.y).toBeGreaterThanOrEqual(0);
          expect(result.x + result.size).toBeLessThanOrEqual(width!);
          expect(result.y + result.size).toBeLessThanOrEqual(height!);
        }
      }
    }
  }
});
