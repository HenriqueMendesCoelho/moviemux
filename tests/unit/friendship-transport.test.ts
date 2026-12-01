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
import rootApi from '../../src/server/api/friendships/index';
import suffixApi from '../../src/server/api/friendships/[...path]';
import {
  readFriendshipCandidates,
  readFriendshipItem,
  readFriendshipPage,
  readFriendshipReceipt,
  readFriendshipRequest,
} from '../../src/modules/friendships/contract';

const recipient = '28a4a317-4772-4f87-9ee2-60b4c68311bb';
const id = 'c5495d9c-714a-4a70-a1cd-41d992b24692';
const second = '6c1d0d65-54f9-4eda-b328-a6675d74bce3';
const identity = {
  display_name: 'Outro cinéfilo',
  avatar_url: null,
  progression_badge: { highest_level_badge: 50, legacy_badge: true },
};
const candidate = { recipient_id: recipient, ...identity };
const item = { friendship_id: id, ...identity, created_at: '2026-12-01T22:30:00.123456789-03:00' };
const page = { items: [item], next_cursor: null };
const jsonHeaders = { 'content-type': 'application/json' };
const fetcher = vi.fn();
function request(
  path: string,
  method = 'GET',
  body?: string,
  headers: Record<string, string> = {},
  original = '/api' + path,
) {
  const responseHeaders = new Headers();
  const api = path.split('?')[0] === '/friendships' ? rootApi : suffixApi;
  const promise = (api as unknown as (event: unknown) => Promise<unknown>)({
    url: new URL('/api' + path, 'http://fixture.test'),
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
    node: { req: { originalUrl: original } },
  });
  return { promise, responseHeaders };
}
function reply(body: unknown, status = 200) {
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
}
beforeEach(() => {
  fetcher.mockReset();
  kit.session.mockReset();
  kit.session.mockResolvedValue({
    user: { roles: ['USER'], generation: 'g', expiresAt: 1000 },
    secure: { accessToken: 'fixture-token' },
  });
  kit.active.mockReturnValue(true);
  kit.revoke.mockReset();
  kit.setStatus.mockReset();
  vi.stubGlobal('fetch', fetcher);
});
afterEach(() => vi.unstubAllGlobals());

describe('private friendship transport', () => {
  test('lists exact candidate and participant views using only session-scoped fixed routes', async () => {
    reply({ items: [candidate], next_cursor: recipient });
    const result = request('/friendships/candidates?limit=1');
    await expect(result.promise).resolves.toEqual({ items: [candidate], next_cursor: recipient });
    expect(result.responseHeaders.get('cache-control')).toBe('no-store, private');
    expect(result.responseHeaders.get('pragma')).toBe('no-cache');
    expect(fetcher.mock.calls[0]![0].href).toBe(
      'http://127.0.0.1:18081/api/monolith/friendships/candidates?limit=1',
    );
    expect(fetcher.mock.calls[0]![1]).toMatchObject({
      method: 'GET',
      cache: 'no-store',
      redirect: 'manual',
      headers: { accept: 'application/json', authorization: 'Bearer fixture-token' },
    });
    for (const view of ['FRIENDS', 'INCOMING', 'OUTGOING', 'BLOCKED']) {
      reply(page);
      await expect(
        request('/friendships?view=' + view + '&limit=20&after=' + second).promise,
      ).resolves.toEqual(page);
    }
    expect(fetcher).toHaveBeenCalledTimes(5);
  });
  test('request allows exact opaque handle and both confirmed new/replay receipts', async () => {
    for (const status of [201, 200]) {
      reply({ friendship_id: id }, status);
      const result = request(
        '/friendships/requests',
        'POST',
        JSON.stringify({ recipient_id: recipient }),
        jsonHeaders,
      );
      await expect(result.promise).resolves.toEqual({ friendship_id: id });
      expect(result.responseHeaders.get('cache-control')).toBe('no-store, private');
      expect(kit.setStatus).toHaveBeenLastCalledWith(expect.anything(), status);
      expect(fetcher.mock.calls.at(-1)![1].body).toBe(JSON.stringify({ recipient_id: recipient }));
      expect(fetcher.mock.calls.at(-1)![1].headers).toEqual({
        accept: 'application/json',
        authorization: 'Bearer fixture-token',
        'content-type': 'application/json',
      });
    }
  });
  test('all lifecycle operations are exact bodyless requests and confirm 204 only', async () => {
    for (const action of ['accept', 'decline', 'remove', 'block', 'unblock']) {
      fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
      await expect(
        request('/friendships/' + id + '/' + action, 'POST').promise,
      ).resolves.toBeNull();
      expect(fetcher.mock.calls.at(-1)![1].body).toBeUndefined();
      expect(kit.setStatus).toHaveBeenLastCalledWith(expect.anything(), 204);
    }
    reply({}, 200);
    await expect(request('/friendships/' + id + '/block', 'POST').promise).rejects.toMatchObject({
      status: 502,
    });
  });
  test('rejects unknown route or wrong method before session and upstream', async () => {
    for (const [path, method] of [
      ['/friendships', 'POST'],
      ['/friendships/requests', 'GET'],
      ['/friendships/candidates', 'POST'],
      ['/friendships/' + id + '/accept', 'GET'],
      ['/friendships/' + id + '/revoke', 'POST'],
      ['/friendships/' + id, 'GET'],
      ['/friendships/admin', 'GET'],
      ['/friendships/' + id + '/read/', 'POST'],
    ])
      await expect(request(path!, method!).promise).rejects.toMatchObject({ status: 404 });
    await expect(
      request('/friendships/candidates', 'GET', undefined, {}, '/api/friendships/%63andidates')
        .promise,
    ).rejects.toMatchObject({ status: 404 });
    expect(kit.session).not.toHaveBeenCalled();
    expect(fetcher).not.toHaveBeenCalled();
  });
  test('rejects missing or extra query values and malformed requests without forwarding', async () => {
    for (const path of [
      '/friendships',
      '/friendships?view=PUBLIC',
      '/friendships?view=FRIENDS&view=BLOCKED',
      '/friendships?view=FRIENDS&limit=0',
      '/friendships?view=FRIENDS&limit=51',
      '/friendships?view=FRIENDS&limit=01',
      '/friendships?view=FRIENDS&after=bad',
      '/friendships?view=FRIENDS&account_id=' + recipient,
      '/friendships/candidates?view=FRIENDS',
      '/friendships/candidates?',
    ])
      await expect(request(path).promise).rejects.toMatchObject({ status: 400 });
    for (const body of [
      '{"recipient_id":"bad"}',
      '{}',
      JSON.stringify({ recipient_id: recipient, account_id: id }),
      '{"recipient_id":"' + recipient + '","recipient_id":"' + id + '"}',
      '{"recipient_id":"' + recipient + '","recipient_\\u0069d":"' + id + '"}',
      '{"recipient_id":"' + recipient + '"}{}',
      ' '.repeat(1100),
    ])
      await expect(
        request('/friendships/requests', 'POST', body, jsonHeaders).promise,
      ).rejects.toMatchObject({ status: 400 });
    await expect(
      request('/friendships/requests', 'POST', JSON.stringify({ recipient_id: recipient }), {
        'content-type': 'text/plain',
      }).promise,
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      request('/friendships/' + id + '/accept?limit=1', 'POST').promise,
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      request('/friendships/' + id + '/remove', 'POST', '{}', jsonHeaders).promise,
    ).rejects.toMatchObject({ status: 400 });
    await expect(request('/friendships/candidates', 'GET', 'x').promise).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      request('/friendships/candidates', 'GET', undefined, { purpose: 'prefetch' }).promise,
    ).rejects.toMatchObject({ status: 400 });
    expect(fetcher).not.toHaveBeenCalled();
  });
  test('rejects malformed or broader private upstream projection, duplicate keys and pages', async () => {
    const duplicate = JSON.stringify(page).replace(
      '"legacy_badge":true',
      '"legacy_badge":true,"legacy_badge":false',
    );
    fetcher.mockResolvedValueOnce(new Response(duplicate));
    await expect(request('/friendships?view=FRIENDS').promise).rejects.toMatchObject({
      status: 502,
    });
    for (const invalid of [
      { ...page, items: [{ ...item, email: 'private@example.invalid' }] },
      { ...page, items: [{ ...item, account_id: recipient }] },
      { ...page, items: [{ ...item, display_name: 'private@example.invalid' }] },
      { ...page, items: [{ ...item, avatar_url: 'https://fixture.invalid/photo.png' }] },
      {
        ...page,
        items: [{ ...item, progression_badge: { highest_level_badge: 51, legacy_badge: true } }],
      },
      { ...page, items: [{ ...item, created_at: 'today' }] },
      { ...page, items: [item, item] },
      { ...page, next_cursor: second },
      { ...page, items: [{ ...item, friendship_id: recipient }, item] },
    ]) {
      reply(invalid);
      await expect(request('/friendships?view=FRIENDS&limit=1').promise).rejects.toMatchObject({
        status: 502,
      });
    }
    reply({ items: [{ ...candidate, account_id: id }], next_cursor: null });
    await expect(request('/friendships/candidates').promise).rejects.toMatchObject({ status: 502 });
    reply({ friendship_id: id, account_id: recipient }, 201);
    await expect(
      request(
        '/friendships/requests',
        'POST',
        JSON.stringify({ recipient_id: recipient }),
        jsonHeaders,
      ).promise,
    ).rejects.toMatchObject({ status: 502 });
    fetcher.mockResolvedValueOnce(new Response(' '.repeat(129 * 1024)));
    await expect(request('/friendships?view=FRIENDS').promise).rejects.toMatchObject({
      status: 502,
    });
  });
  test('session isolation and sanitized errors never forward secret upstream response details', async () => {
    kit.session.mockRejectedValueOnce({ status: 401 });
    await expect(request('/friendships?view=FRIENDS').promise).rejects.toMatchObject({
      status: 401,
    });
    expect(fetcher).not.toHaveBeenCalled();
    for (const status of [400, 403, 404, 409, 429, 500]) {
      reply(
        { code: 'private.backend.detail', email: 'private@example.invalid', account_id: recipient },
        status,
      );
      await expect(request('/friendships/' + id + '/block', 'POST').promise).rejects.toMatchObject({
        status: status === 500 ? 502 : status,
      });
    }
    reply({ secret: 'ignored' }, 401);
    await expect(request('/friendships/candidates').promise).rejects.toMatchObject({ status: 401 });
    expect(kit.revoke).toHaveBeenCalledWith('g', 1000);
    reply(page);
    kit.active.mockReturnValueOnce(false);
    await expect(request('/friendships?view=FRIENDS').promise).rejects.toMatchObject({
      status: 401,
    });
    expect(kit.revoke).toHaveBeenCalledTimes(2);
    fetcher.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: 'https://fixture.invalid' } }),
    );
    await expect(request('/friendships/candidates').promise).rejects.toMatchObject({ status: 502 });
  });
});

describe('shared minimal friendship contract', () => {
  test('validates candidate and participant identity without exposing or accepting extra fields', () => {
    expect(readFriendshipCandidates({ items: [candidate], next_cursor: null })).toEqual({
      items: [candidate],
      next_cursor: null,
    });
    expect(readFriendshipPage(page)).toEqual(page);
    expect(readFriendshipPage(page, 20, id)).toBeUndefined();
    expect(readFriendshipPage({ items: [], next_cursor: id })).toBeUndefined();
    expect(readFriendshipItem({ ...item, progression_badge: null })).toMatchObject({
      progression_badge: null,
    });
    expect(readFriendshipItem({ ...item, account_id: recipient })).toBeUndefined();
    expect(readFriendshipRequest({ recipient_id: recipient })).toEqual({ recipient_id: recipient });
    expect(readFriendshipReceipt({ friendship_id: id })).toEqual({ friendship_id: id });
    expect(readFriendshipReceipt({ friendship_id: id, recipient_id: recipient })).toBeUndefined();
  });
});
