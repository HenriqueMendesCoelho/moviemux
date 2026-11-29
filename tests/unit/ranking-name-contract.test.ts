import { expect, test } from 'vitest';
import { rankingNameBody, rankingNameResponse } from '../../src/server/utils/ranking-name-contract';
import { allowedApiPath, assertRankingReadQuery } from '../../src/server/utils/upstream';
const path = '/movies/collections/11111111-1111-4111-8111-111111111111/settings/name';
test('collection name is an exact scoped GET/PUT, and normalized empty legacy names are readable', () => {
  expect(allowedApiPath(path, 'GET')).toBe(true);
  expect(allowedApiPath(path, 'PUT')).toBe(true);
  expect(allowedApiPath(path, 'PATCH')).toBe(false);
  expect(() =>
    assertRankingReadQuery(path, 'GET', new URLSearchParams('owner=true'), true),
  ).toThrow();
  expect(rankingNameResponse('read', 200, '{"name":null}').data).toEqual({ name: null });
  const body = rankingNameBody('write', '{"name":"  Cinema 🎬  "}', 'application/json');
  expect(body).toBe('{"name":"Cinema 🎬"}');
  expect(rankingNameResponse('write', 200, body!, body).data).toEqual({ name: 'Cinema 🎬' });
  expect(() => rankingNameResponse('write', 200, '{"name":"Other"}', body)).toThrow();
});
test.each([
  '{}',
  '{"name":null}',
  '{"name":""}',
  '{"name":"X","owner":true}',
  '{"name":"A","name":"B"}',
  '{"name":"\\u0000"}',
  '{"name":"' + 'x'.repeat(121) + '"}',
])('rejects invalid writes %s', (body) => {
  expect(() => rankingNameBody('write', body, 'application/json')).toThrow();
});
