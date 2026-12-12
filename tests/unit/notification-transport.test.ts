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
  createError: (value: { status: number; message: string }) =>
    Object.assign(new Error(value.message), value),
  setResponseStatus: kit.status,
  useRuntimeConfig: () => ({ apiUpstream: 'http://127.0.0.1:18081/api/monolith' }),
}));
vi.mock('../../src/server/utils/session', () => ({
  readActiveSession: kit.session,
  isActiveSession: kit.active,
}));
vi.mock('../../src/server/utils/session-registry', () => ({ revokeSession: kit.revoke }));
import Handler, {
  notificationOperation,
  notificationQuery,
} from '../../src/server/utils/notification-handler';
const id = '00000000-0000-4000-8000-000000000001';
const token = 'fixture-only';
function request(
  path: string,
  method = 'GET',
  headers: Record<string, string> = {},
  body?: string,
) {
  const res = new Headers();
  const value = (Handler as unknown as (event: unknown) => Promise<unknown>)({
    url: new URL('/api' + path, 'http://fixture.test'),
    node: { req: { originalUrl: '/api' + path } },
    req: {
      method,
      headers: new Headers(headers),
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
    res: { headers: res },
  });
  return { value, res };
}
beforeEach(() => {
  vi.resetAllMocks();
  kit.active.mockReturnValue(true);
  kit.session.mockResolvedValue({
    user: { generation: 'one', expiresAt: Date.now() + 60000 },
    secure: { accessToken: token },
  });
  vi.stubGlobal('fetch', kit.fetch);
});
describe('notification BFF', () => {
  it('accepts only the exact private operations and bounded query', () => {
    expect(notificationOperation('/notifications', 'GET')).toBe('list');
    expect(notificationOperation('/notifications/' + id + '/read', 'POST')).toBe('read');
    expect(notificationOperation('/notifications/read-all', 'POST')).toBe('read');
    expect(notificationQuery('list', 'limit=50&after=' + id).after).toBe(id);
    expect(() => notificationQuery('list', 'limit=51')).toThrow();
    expect(() => notificationQuery('count', 'limit=1')).toThrow();
    expect(() => notificationQuery('list', 'limit=1&limit=2')).toThrow();
  });
  it('returns only validated private content with no-store', async () => {
    kit.fetch.mockResolvedValue(new Response(JSON.stringify({ count: 2 }), { status: 200 }));
    const { value, res } = request('/notifications/unread-count');
    await expect(value).resolves.toEqual({ count: 2 });
    expect(res.get('cache-control')).toBe('no-store, private');
    expect(String(kit.fetch.mock.calls[0]?.[0])).toBe(
      'http://127.0.0.1:18081/api/monolith/notifications/unread-count',
    );
  });
  it('rejects unexpected upstream fields, unauthorized session, and unexpected body', async () => {
    kit.fetch.mockResolvedValue(
      new Response(JSON.stringify({ count: 2, account_id: 'not allowed' }), { status: 200 }),
    );
    await expect(request('/notifications/unread-count').value).rejects.toMatchObject({
      status: 502,
    });
    kit.session.mockRejectedValueOnce({ status: 401 });
    await expect(request('/notifications').value).rejects.toMatchObject({ status: 401 });
    await expect(
      request('/notifications/read-all', 'POST', {}, 'body').value,
    ).rejects.toMatchObject({ status: 400 });
  });
  it('confirms bodyless marking only on 204', async () => {
    kit.fetch.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(request('/notifications/' + id + '/read', 'POST').value).resolves.toBeNull();
    expect(kit.status).toHaveBeenCalledWith(expect.anything(), 204);
  });
});

it('forwards the owner opt-in only for list requests and passes through a bounded owner', async () => {
  const row = {
    notification_id: id,
    kind: 'WATCHLIST_MOVIE_ADDED',
    created_at: '2026-12-02T12:20:00Z',
    unread: true,
    title: 'Film',
    collection_name: 'Shared',
    scope_id: id,
    target_id: id,
  };
  const attributed = { ...row, watchlist_owner_name: 'Owner' };
  const page = (item: object) => ({ items: [item], next_cursor: null });
  const header = 'x-moviemux-notification-owner';
  kit.fetch.mockResolvedValueOnce(Response.json(page(attributed)));
  await expect(request('/notifications', 'GET', { [header]: '1' }).value).resolves.toEqual(
    page(attributed),
  );
  expect(kit.fetch.mock.calls[0]?.[1].headers[header]).toBe('1');
  kit.fetch.mockResolvedValueOnce(Response.json(page(row)));
  await expect(request('/notifications', 'GET', { [header]: '1' }).value).resolves.toEqual(
    page(row),
  );
  kit.fetch.mockResolvedValueOnce(Response.json(page(row)));
  await expect(request('/notifications').value).resolves.toEqual(page(row));
  expect(kit.fetch.mock.calls[2]?.[1].headers[header]).toBeUndefined();
  kit.fetch.mockResolvedValueOnce(Response.json({ count: 1 }));
  await expect(
    request('/notifications/unread-count', 'GET', { [header]: '1' }).value,
  ).resolves.toEqual({ count: 1 });
  expect(kit.fetch.mock.calls[3]?.[1].headers[header]).toBeUndefined();
});
