import { expect, test } from 'vitest';
import { normalizeRatingComment } from '../../src/modules/ranking/utils/ratingComment';
import {
  reviewPage,
  ownStatus,
} from '../../src/modules/ranking/utils/collectionRoundReviewsContract';
import { ownRatingRecovery } from '../../src/modules/ranking/utils/ownRatingRecoveryContract';
const round = '11111111-1111-4111-8111-111111111111';
const review = {
  public_code: '22222222-2222-4222-8222-222222222222',
  display_name: 'Member',
  deleted: false,
  own: false,
  score: 8,
  comment: 'Synthetic written evaluation',
  created_at: '2026-12-02T00:00:00Z',
  updated_at: null,
};
test('hidden peer comments are rejected while own draft remains readable privately', () => {
  expect(() =>
    reviewPage({ round_id: round, revealed: false, items: [review], total: 1 }, round),
  ).toThrow();
  expect(
    reviewPage({ round_id: round, revealed: true, items: [review], total: 1 }, round).items[0]
      ?.comment,
  ).toBe(review.comment);
  expect(
    ownStatus({ round_id: round, present: true, score: 8, comment: review.comment }, round).comment,
  ).toBe(review.comment);
  expect(() =>
    ownStatus({ round_id: round, present: false, score: null, comment: review.comment }, round),
  ).toThrow();
  expect(
    ownRatingRecovery({ round_id: round, score: 8, comment: review.comment }, round, 'restore'),
  ).toMatchObject({ comment: review.comment });
});
test('rating comment normalization matches the server and rejects malformed input', () => {
  expect(normalizeRatingComment(' \u00a0Hey\r\n🎬\t')).toBe('Hey\n🎬');
  expect(normalizeRatingComment('  \n')).toBeNull();
  expect(normalizeRatingComment('😀'.repeat(250))).toHaveLength(500);
  for (const bad of [1, {}, 'x'.repeat(501), '\u0001', '\ud800'])
    expect(() => normalizeRatingComment(bad)).toThrow();
});
