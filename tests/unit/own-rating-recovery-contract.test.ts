import { expect, test } from 'vitest';
import { ownStatus } from '../../src/modules/ranking/utils/collectionRoundReviewsContract';
import { ownRatingRecovery } from '../../src/modules/ranking/utils/ownRatingRecoveryContract';
const round = '11111111-1111-4111-8111-111111111111';
const until = '2026-11-30T21:00:00Z';
test('validates recoverable deletion receipt and status without exposing deleted rating', () => {
  const result = ownRatingRecovery({ round_id: round, recoverable_until: until }, round, 'remove');
  expect(result).toEqual({ roundId: round, recoverableUntil: until });
  expect(ownRatingRecovery(result, round, 'remove')).toEqual(result);
  expect(
    ownStatus({ round_id: round, present: false, score: null, recoverable_until: until }, round)
      .recoverableUntil,
  ).toBe(until);
  expect(() =>
    ownStatus({ round_id: round, present: false, score: 3, recoverable_until: until }, round),
  ).toThrow();
  expect(() =>
    ownRatingRecovery({ round_id: 'wrong', recoverable_until: until }, round, 'remove'),
  ).toThrow();
  expect(ownRatingRecovery({ round_id: round, score: 0 }, round, 'restore')).toEqual({
    roundId: round,
    score: 0,
  });
});
