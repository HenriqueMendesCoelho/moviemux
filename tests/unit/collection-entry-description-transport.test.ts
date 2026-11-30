import { afterEach, expect, test, vi } from 'vitest';
vi.mock('nuxt/server', () => ({
  createError: (options: { status: number; message: string }) =>
    Object.assign(new Error(options.message), options),
  useRuntimeConfig: () => ({ apiUpstream: 'http://127.0.0.1:18081/api' }),
}));
import {
  allowedApiPath,
  assertRankingReadQuery,
  upstreamRequest,
} from '../../src/server/utils/upstream';
import { rankingRequestBody } from '../../src/server/utils/ranking-requests';
const path =
  '/movies/collections/aaaaaaaa-1111-4111-8111-111111111111/entries/bbbbbbbb-2222-4222-8222-222222222222/description';
const note = { entry_description: 'Cinema\nFamily' };
afterEach(() => vi.unstubAllGlobals());
test('only exact authorized PUT route, explicit note or null clear', () => {
  expect(allowedApiPath(path, 'PUT')).toBe(true);
  for (const method of ['GET', 'POST', 'PATCH', 'DELETE'])
    expect(allowedApiPath(path, method)).toBe(false);
  expect(() => assertRankingReadQuery(path, 'PUT', new URLSearchParams('other=x'))).toThrow();
  expect(rankingRequestBody(path, 'PUT', JSON.stringify(note), 'application/json')).toBe(
    JSON.stringify(note),
  );
  expect(rankingRequestBody(path, 'PUT', '{"entry_description":null}', 'application/json')).toBe(
    '{"entry_description":null}',
  );
});
test.each([
  '{}',
  '{"entry_description":1}',
  '{"entry_description":"x","entry_description":"y"}',
  '{"entry_description":"x","owner":"y"}',
  JSON.stringify({ entry_description: 'a'.repeat(501) }),
])('rejects invalid edit body %#', (raw) => {
  expect(() => rankingRequestBody(path, 'PUT', raw, 'application/json')).toThrow(
    expect.objectContaining({ status: 400 }),
  );
});
test('scoped response accepts exact note and rejects unconfirmed write', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(new Response(JSON.stringify(note), { status: 200 }))
    .mockResolvedValueOnce(
      new Response(JSON.stringify({ ...note, other: 'private' }), { status: 200 }),
    );
  vi.stubGlobal('fetch', fetch);
  const opts = {
    method: 'PUT',
    contentType: 'application/json',
    body: JSON.stringify(note),
    token: 'synthetic',
  };
  await expect(upstreamRequest(path, opts)).resolves.toEqual({ status: 200, data: note });
  await expect(upstreamRequest(path, opts)).rejects.toMatchObject({ status: 502 });
});
