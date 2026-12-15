import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
const kit = vi.hoisted(() => ({
  active: vi.fn(),
  session: vi.fn(),
  revoke: vi.fn(),
  setStatus: vi.fn(),
  config: { apiUpstream: 'http://127.0.0.1:18081/api/monolith' },
}));
vi.mock('nuxt/server', () => ({
  defineEventHandler: (handler: unknown) => handler,
  createError: (value: { status: number; message: string }) =>
    Object.assign(new Error(value.message), value),
  setResponseStatus: kit.setStatus,
  useRuntimeConfig: () => kit.config,
}));
vi.mock('../../src/server/utils/session', () => ({
  readActiveSession: kit.session,
  isActiveSession: kit.active,
}));
vi.mock('../../src/server/utils/session-registry', () => ({ revokeSession: kit.revoke }));
import api from '../../src/server/api/progression/[...path]';
import {
  progressionOperation,
  progressionBody,
  progressionResponse,
} from '../../src/server/utils/progression';

const uuid = '28a4a317-4772-4f87-9ee2-60b4c68311bb';
const admin = `/progression/admin/accounts/${uuid}/legacy-badge`;
const me = {
  policy_version: 'xp-v1',
  level: 1001,
  total_xp: '1000000.1',
  xp_into_level: '200.5',
  xp_to_next_level: '700.0',
  highest_level_badge: 1000,
  legacy_badge: true,
};
const fetcher = vi.fn();
function request(
  path: string,
  method: string,
  body?: string,
  headers: Record<string, string> = {},
) {
  const raw = '/api' + path;
  const responseHeaders = new Headers();
  const promise = (api as unknown as (event: unknown) => Promise<unknown>)({
    url: new URL(raw, 'http://fixture.test'),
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
    res: { headers: responseHeaders },
    node: { req: { originalUrl: raw } },
  });
  return { promise, responseHeaders };
}
beforeEach(() => {
  fetcher.mockReset();
  kit.session.mockResolvedValue({
    user: { roles: ['USER'], generation: 'g', expiresAt: 1000 },
    secure: { accessToken: 'fixture-token' },
  });
  kit.active.mockReturnValue(true);
  kit.setStatus.mockReset();
  kit.revoke.mockReset();
  vi.stubGlobal('fetch', fetcher);
});
afterEach(() => vi.unstubAllGlobals());

describe('progression transport', () => {
  test('own scalar progression reads emit no external data and no-store', async () => {
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify(me), { status: 200 }));
    const { promise, responseHeaders } = request('/progression/me', 'GET');
    expect(await promise).toEqual(me);
    expect(responseHeaders.get('cache-control')).toBe('no-store, private');
    expect(fetcher.mock.calls[0]![0].href).toBe(
      'http://127.0.0.1:18081/api/monolith/progression/me',
    );
    expect(fetcher.mock.calls[0]![1]).toMatchObject({
      cache: 'no-store',
      redirect: 'manual',
      headers: { accept: 'application/json', authorization: 'Bearer fixture-token' },
    });
  });
  test('navigation only accepts the matching target fields', async () => {
    const payload = { action: 'OPEN_MOVIE_ENTRY', collection_id: uuid, entry_id: uuid };
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify(me), { status: 200 }));
    await expect(
      request('/progression/me/navigation', 'POST', JSON.stringify(payload), {
        'content-type': 'application/json',
      }).promise,
    ).resolves.toEqual(me);
    expect(fetcher.mock.calls[0]![1].body).toBe(JSON.stringify(payload));
    expect(
      progressionBody('navigation', JSON.stringify({ action: 'OPEN_PROFILE' }), 'application/json'),
    ).toBe('{"action":"OPEN_PROFILE"}');
    expect(
      progressionBody(
        'navigation',
        JSON.stringify({ action: 'OPEN_COLLECTION', collection_id: uuid }),
        'application/json',
      ),
    ).toBe(JSON.stringify({ action: 'OPEN_COLLECTION', collection_id: uuid }));
  });
  test('own acknowledgement allows only exact positive earned payload and validates durable response', async () => {
    const path = '/progression/me/badges/acknowledge';
    const body = { highest_level_badge: 90, legacy_badge: true };
    const credited = { ...me, acknowledged_level_badge: 90, acknowledged_legacy_badge: true };
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify(credited), { status: 200 }));
    const { promise, responseHeaders } = request(path, 'POST', JSON.stringify(body), {
      'content-type': 'application/json',
    });
    await expect(promise).resolves.toEqual(credited);
    expect(responseHeaders.get('cache-control')).toBe('no-store, private');
    expect(fetcher.mock.calls[0]![1].body).toBe(JSON.stringify(body));
    expect(progressionOperation(path, 'GET')).toBeUndefined();
    for (const invalid of [
      '{"highest_level_badge":null,"legacy_badge":false}',
      '{"highest_level_badge":91,"legacy_badge":true}',
      '{"highest_level_badge":90,"legacy_badge":true,"account_id":"x"}',
      '{"highest_level_badge":90,"legacy_badge":true,"legacy_badge":false}',
    ]) {
      await expect(
        request(path, 'POST', invalid, { 'content-type': 'application/json' }).promise,
      ).rejects.toMatchObject({ status: 400 });
    }
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(() => progressionResponse('acknowledge', 200, JSON.stringify(me))).toThrow();
    expect(() =>
      progressionResponse(
        'read',
        200,
        JSON.stringify({ ...credited, acknowledged_level_badge: 1100 }),
      ),
    ).toThrow();
    expect(progressionResponse('read', 200, JSON.stringify(me))).toEqual(me);
  });
  test('unsupported progression shapes are denied before upstream', async () => {
    await expect(request('/progression/me/stats', 'GET').promise).rejects.toMatchObject({
      status: 404,
    });
    await expect(request('/progression/me?other=1', 'GET').promise).rejects.toMatchObject({
      status: 400,
    });
    await expect(request('/progression/me', 'GET', '{}').promise).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      request(
        '/progression/me/navigation',
        'POST',
        '{"action":"OPEN_PROFILE","collection_id":"' + uuid + '"}',
        { 'content-type': 'application/json' },
      ).promise,
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      request(
        '/progression/me/navigation',
        'POST',
        '{"action":"OPEN_PROFILE","action":"OPEN_DISCOVER"}',
        { 'content-type': 'application/json' },
      ).promise,
    ).rejects.toMatchObject({ status: 400 });
    expect(fetcher).not.toHaveBeenCalled();
  });
  test('non-admin cannot read or write medal, backend response authoritative for admin', async () => {
    await expect(request(admin, 'GET').promise).rejects.toMatchObject({ status: 403 });
    await expect(
      request(admin, 'PUT', '{"granted":true}', { 'content-type': 'application/json' }).promise,
    ).rejects.toMatchObject({ status: 403 });
    expect(fetcher).not.toHaveBeenCalled();
    kit.session.mockResolvedValue({
      user: { roles: ['ADM'], generation: 'g', expiresAt: 1000 },
      secure: { accessToken: 'fixture-token' },
    });
    fetcher.mockResolvedValueOnce(new Response('{"granted":false}', { status: 200 }));
    await expect(request(admin, 'GET').promise).resolves.toEqual({ granted: false });
    fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(
      request(admin, 'PUT', '{"granted":true}', { 'content-type': 'application/json' }).promise,
    ).resolves.toBeNull();
    expect(kit.setStatus).toHaveBeenLastCalledWith(expect.anything(), 204);
  });
  test('administration receipts and progression projection are exact', () => {
    expect(progressionOperation(admin, 'GET')).toBe('admin-read');
    expect(() => progressionResponse('admin-write', 200, '{"granted":true}')).toThrow();
    expect(() =>
      progressionResponse('read', 200, JSON.stringify({ ...me, legacy_badge: 'true' })),
    ).toThrow();
    expect(() =>
      progressionResponse('read', 200, JSON.stringify({ ...me, highest_level_badge: 900 })),
    ).toThrow();
    expect(() =>
      progressionResponse('read', 200, JSON.stringify({ ...me, total_xp: 99.0 })),
    ).toThrow();
    expect(() => progressionResponse('admin-read', 200, '{"granted":true,"other":1}')).toThrow();
  });
  test('session change discards delayed progression result', async () => {
    kit.active.mockReturnValue(false);
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify(me), { status: 200 }));
    await expect(request('/progression/me', 'GET').promise).rejects.toMatchObject({ status: 401 });
    expect(kit.revoke).toHaveBeenCalledWith('g', 1000);
  });
});

describe('XP event transport', () => {
  const collection = '/progression/events';
  const payload = {
    title: 'Festival',
    starts_at: '2027-01-01T22:00:00Z',
    ends_at: '2027-01-02T01:00:00Z',
  };
  const event = { ...payload, id: uuid, canceled_at: null };
  const headers = { 'content-type': 'application/json' };

  test('ordinary accounts may read the active event, never schedule, list or cancel', async () => {
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify({ event })));
    const active = request(collection + '/active', 'GET');
    await expect(active.promise).resolves.toEqual({ event });
    expect(active.responseHeaders.get('cache-control')).toBe('no-store, private');
    await expect(request(collection, 'GET').promise).rejects.toMatchObject({ status: 403 });
    await expect(
      request(collection, 'POST', JSON.stringify(payload), headers).promise,
    ).rejects.toMatchObject({ status: 403 });
    await expect(request(collection + '/' + uuid, 'DELETE').promise).rejects.toMatchObject({
      status: 403,
    });
    expect(fetcher).toHaveBeenCalledOnce();
  });

  test('admin may schedule and cancel only within the exact event contract', async () => {
    kit.session.mockResolvedValue({
      user: { roles: ['ADM'], generation: 'g', expiresAt: 1000 },
      secure: { accessToken: 'fixture-token' },
    });
    fetcher.mockResolvedValueOnce(new Response(JSON.stringify(event), { status: 201 }));
    await expect(
      request(collection, 'POST', JSON.stringify(payload), headers).promise,
    ).resolves.toEqual(event);
    expect(fetcher.mock.calls[0]![1].body).toEqual(JSON.stringify(payload));
    await expect(
      request(collection, 'POST', JSON.stringify({ ...payload, multiplier: 5 }), headers).promise,
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      request(collection + '/' + uuid, 'DELETE', '{}', headers).promise,
    ).rejects.toMatchObject({ status: 400 });
    await expect(request(collection + '/active', 'DELETE').promise).rejects.toMatchObject({
      status: 404,
    });
    fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(request(collection + '/' + uuid, 'DELETE').promise).resolves.toBeNull();
    expect(kit.setStatus).toHaveBeenLastCalledWith(expect.anything(), 204);
    expect(() =>
      progressionResponse('admin-events', 200, JSON.stringify([event, event])),
    ).toThrow();
    expect(() =>
      progressionResponse(
        'event-active',
        200,
        JSON.stringify({ event: { ...event, actor_id: uuid } }),
      ),
    ).toThrow();
  });
});
