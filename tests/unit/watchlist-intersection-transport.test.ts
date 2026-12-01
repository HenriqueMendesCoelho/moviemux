import { afterEach, beforeEach, expect, test, vi } from 'vitest';
const kit = vi.hoisted(() => ({
  session: vi.fn(),
  active: vi.fn(),
  revoke: vi.fn(),
  status: vi.fn(),
}));
vi.mock('nuxt/server', () => ({
  defineEventHandler: (handler: unknown) => handler,
  createError: (value: { status: number; message: string }) =>
    Object.assign(new Error(value.message), value),
  useRuntimeConfig: () => ({ apiUpstream: 'http://127.0.0.1:18081/api/monolith' }),
  setResponseStatus: kit.status,
}));
vi.mock('../../src/server/utils/session', () => ({
  readActiveSession: kit.session,
  isActiveSession: kit.active,
}));
vi.mock('../../src/server/utils/session-registry', () => ({ revokeSession: kit.revoke }));
import route from '../../src/server/api/movies/collections/[collection]/watchlists/[watchlist]/intersection/index';
import removeRoute from '../../src/server/api/movies/collections/[collection]/watchlists/[watchlist]/intersection/remove';
const path =
  '/movies/collections/11111111-1111-4111-8111-111111111111/watchlists/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/intersection';
const fetcher = vi.fn();
function request(suffix = '', method = 'GET', body?: string) {
  const headers = new Headers();
  const handler = suffix.startsWith('/remove') ? removeRoute : route;
  const response = (handler as unknown as (event: unknown) => Promise<unknown>)({
    url: new URL('/api' + path + suffix, 'http://fixture.test'),
    req: {
      method,
      headers: new Headers(body === undefined ? {} : { 'content-type': 'application/json' }),
      body:
        body === undefined
          ? null
          : new ReadableStream({
              start(controller) {
                controller.enqueue(new TextEncoder().encode(body));
                controller.close();
              },
            }),
    },
    res: { headers },
    node: { req: { originalUrl: '/api' + path + suffix } },
  });
  return { response, headers };
}
beforeEach(() => {
  fetcher.mockReset();
  kit.session.mockResolvedValue({
    user: { generation: 'fixture', expiresAt: 1000 },
    secure: { accessToken: 'fixture-token' },
  });
  kit.active.mockReturnValue(true);
  vi.stubGlobal('fetch', fetcher);
});
afterEach(() => vi.unstubAllGlobals());
test('authorized exact scoped review receives only validated intersection and no-store', async () => {
  fetcher.mockResolvedValueOnce(
    new Response(JSON.stringify({ items: [{ tmdb_id: 11 }], next_cursor: null })),
  );
  const result = request('?limit=50&after=10');
  await expect(result.response).resolves.toEqual({ items: [{ tmdb_id: 11 }], next_cursor: null });
  expect(result.headers.get('cache-control')).toBe('no-store, private');
  expect(fetcher.mock.calls[0]![0].href).toBe(
    'http://127.0.0.1:18081/api/monolith' + path + '?limit=50&after=10',
  );
  expect(fetcher.mock.calls[0]![1].headers.authorization).toBe('Bearer fixture-token');
});
test('confirmed atomic removal exact matching selected IDs, stale response never confirmed', async () => {
  fetcher.mockResolvedValueOnce(
    new Response(JSON.stringify({ removed_tmdb_ids: [11, 12], removed_count: 2 })),
  );
  await expect(request('/remove', 'POST', '{"tmdb_ids":[11,12]}').response).resolves.toEqual({
    removed_tmdb_ids: [11, 12],
    removed_count: 2,
  });
  expect(fetcher.mock.calls[0]![1].body).toBe('{"tmdb_ids":[11,12]}');
  fetcher.mockResolvedValueOnce(
    new Response(JSON.stringify({ code: 'wishlist.intersection_stale' }), { status: 409 }),
  );
  await expect(request('/remove', 'POST', '{"tmdb_ids":[11,12]}').response).rejects.toMatchObject({
    status: 409,
  });
});
test('does not treat incomplete receipt as success or pass arbitrary shape', async () => {
  fetcher.mockResolvedValueOnce(
    new Response(JSON.stringify({ removed_tmdb_ids: [11], removed_count: 1 })),
  );
  await expect(request('/remove', 'POST', '{"tmdb_ids":[11,12]}').response).rejects.toMatchObject({
    status: 502,
  });
  await expect(request('/remove', 'POST', '{"tmdb_ids":[11,11]}').response).rejects.toMatchObject({
    status: 400,
  });
  expect(fetcher).toHaveBeenCalledTimes(1);
});
