import { expect, test, vi } from 'vitest';
vi.mock('nuxt/server', () => ({
  createError: (v: object) => Object.assign(new Error('request failed'), v),
}));
import { rankingRequestBody } from '../../src/server/utils/ranking-requests';
import { allowedApiPath, assertRankingReadQuery } from '../../src/server/utils/upstream';
import { roundRevealResponse } from '../../src/server/utils/round-reveal';
const rank = '11111111-1111-4111-8111-111111111111',
  entry = '22222222-2222-4222-8222-222222222222',
  round = '33333333-3333-4333-8333-333333333333';
const path = `/movies/collections/${rank}/entries/${entry}/rounds/${round}/reveal`;
test('exact scoped bodyless POST only', () => {
  expect(allowedApiPath(path, 'POST')).toBe(true);
  expect(allowedApiPath(path, 'GET')).toBe(false);
  expect(allowedApiPath(path + '/extra', 'POST')).toBe(false);
  expect(rankingRequestBody(path, 'POST', undefined, undefined)).toBeUndefined();
  expect(() => rankingRequestBody(path, 'POST', '{}', 'application/json')).toThrow();
  expect(() => assertRankingReadQuery(path, 'POST', new URLSearchParams('a=1'), true)).toThrow();
});
test('receipt exact identity, number and true only', () => {
  const valid = { round_id: round, round_number: 2, revealed: true };
  expect(roundRevealResponse(round, 200, JSON.stringify(valid))).toEqual({
    status: 200,
    data: valid,
  });
  for (const bad of [
    { ...valid, round_id: entry },
    { ...valid, revealed: false },
    { ...valid, round_number: 0 },
    { ...valid, score: 10 },
  ])
    expect(() => roundRevealResponse(round, 200, JSON.stringify(bad))).toThrow();
  expect(() =>
    roundRevealResponse(
      round,
      200,
      `{"round_id":"${round}","round_number":2,"revealed":false,"revealed":true}`,
    ),
  ).toThrow();
});
