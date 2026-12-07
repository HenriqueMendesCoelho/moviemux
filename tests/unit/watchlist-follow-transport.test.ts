import { beforeEach, describe, expect, it, vi } from 'vitest';
const kit = vi.hoisted(() => ({
  session: vi.fn(),
  active: vi.fn(),
  revoke: vi.fn(),
  status: vi.fn(),
  fetch: vi.fn(),
}));
vi.mock('nuxt/server', () => ({
  defineEventHandler: (handler: unknown) => handler,
  createError: (v: { status: number; message: string }) => Object.assign(new Error(v.message), v),
  setResponseStatus: kit.status,
  useRuntimeConfig: () => ({ apiUpstream: 'http://127.0.0.1:18081/api/monolith' }),
}));
vi.mock('../../src/server/utils/session', () => ({
  readActiveSession: kit.session,
  isActiveSession: kit.active,
}));
vi.mock('../../src/server/utils/session-registry', () => ({ revokeSession: kit.revoke }));
import Handler, {
  watchlistFollowOperation,
  followQuery,
  parseFollowBody,
} from '../../src/server/utils/watchlist-follow-handler';
const id = '00000000-0000-4000-8000-000000000001',
  path = '/user/wishlist/' + id + '/follow';
function request(route: string, method = 'GET', body?: string) {
  const res = new Headers();
  const value = (Handler as unknown as (event: unknown) => Promise<unknown>)({
    url: new URL('/api' + route, 'http://fixture.test'),
    node: { req: { originalUrl: '/api' + route } },
    req: {
      method,
      headers: new Headers(body === undefined ? {} : { 'content-type': 'application/json' }),
      body:
        body === undefined
          ? null
          : new ReadableStream({
              start(c) {
                c.enqueue(new TextEncoder().encode(body));
                c.close();
              },
            }),
    },
    res: { headers: res },
  });
  return { value, res };
}
beforeEach(() => {
  vi.resetAllMocks();
  kit.active.mockReturnValue(true);
  kit.session.mockResolvedValue({
    user: { generation: 'one', expiresAt: Date.now() + 60000 },
    secure: { accessToken: 'fixture-only' },
  });
  vi.stubGlobal('fetch', kit.fetch);
});
describe('watchlist follow transport', () => {
  it('accepts only expected methods and bounded query/body', () => {
    expect(watchlistFollowOperation(path, 'PUT')).toBe('follow');
    expect(watchlistFollowOperation('/user/wishlist/followed', 'GET')).toBe('list');
    expect(followQuery('list', 'limit=50&after=' + id)).toMatchObject({ limit: 50, after: id });
    expect(parseFollowBody('{}')).toEqual({});
    expect(parseFollowBody('{"muted":true}')).toEqual({ muted: true });
    expect(() => parseFollowBody('{"unknown":true}')).toThrow();
    expect(() => followQuery('list', 'limit=51')).toThrow();
  });
  it('retrieves follower directory through authenticated fixed GET with bounded response', async () => {
    const target = '/user/wishlist/' + id + '/followers';
    expect(watchlistFollowOperation(target, 'GET')).toBe('followers');
    expect(watchlistFollowOperation(target, 'PUT')).toBeUndefined();
    expect(followQuery('followers', 'limit=1&after=' + id)).toMatchObject({ limit: 1, after: id });
    const page = { items: [{ id, name: 'Viewer', avatar_url: null }], next_cursor: null };
    kit.fetch.mockResolvedValueOnce(new Response(JSON.stringify(page), { status: 200 }));
    const { value, res } = request(target);
    await expect(value).resolves.toEqual(page);
    expect(res.get('cache-control')).toBe('no-store, private');
    expect(String(kit.fetch.mock.calls[0][0])).toBe('http://127.0.0.1:18081/api/monolith' + target);
    kit.fetch.mockResolvedValueOnce(new Response('', { status: 404 }));
    await expect(request(target).value).rejects.toMatchObject({ status: 404 });
  });
  it('forwards confirmed follow and no-store only to fixed route', async () => {
    kit.fetch.mockResolvedValue(
      new Response(JSON.stringify({ following: true, muted: true }), { status: 200 }),
    );
    const { value, res } = request(path, 'PUT', '{"muted":true}');
    await expect(value).resolves.toEqual({ following: true, muted: true });
    expect(res.get('cache-control')).toBe('no-store, private');
    expect(String(kit.fetch.mock.calls[0][0])).toBe('http://127.0.0.1:18081/api/monolith' + path);
    expect(kit.fetch.mock.calls[0][1].body).toBe('{"muted":true}');
  });
  it('unfollow only succeeds on 204 and status validation remains exact', async () => {
    kit.fetch.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(request(path, 'DELETE').value).resolves.toBeNull();
    expect(kit.status).toHaveBeenCalledWith(expect.anything(), 204);
    kit.fetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ following: true, muted: false, extra: 'x' }), { status: 200 }),
    );
    await expect(request(path).value).rejects.toMatchObject({ status: 502 });
  });
});
