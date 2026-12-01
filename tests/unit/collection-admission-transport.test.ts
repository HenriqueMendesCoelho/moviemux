import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const auth = vi.hoisted(() => ({
  session: vi.fn(),
  active: vi.fn(),
  revoke: vi.fn(),
  status: vi.fn(),
}));
vi.mock('nuxt/server', () => ({
  defineEventHandler: (handler: unknown) => handler,
  createError: (value: { status: number; message: string; data?: unknown }) =>
    Object.assign(new Error(value.message), value),
  setResponseStatus: auth.status,
  useRuntimeConfig: () => ({ apiUpstream: 'http://127.0.0.1:18081/api' }),
}));
vi.mock('../../src/server/utils/session', () => ({
  readActiveSession: auth.session,
  isActiveSession: auth.active,
}));
vi.mock('../../src/server/utils/session-registry', () => ({ revokeSession: auth.revoke }));
vi.mock('../../src/server/utils/turnstile', () => ({
  protectedBody: vi.fn(),
  turnstileAction: vi.fn(),
}));
import api from '../../src/server/api/[...path]';
import { allowedApiPath, upstreamRequest } from '../../src/server/utils/upstream';
import { rankingRequestBody } from '../../src/server/utils/ranking-requests';

const id = 'abcdefab-2222-4222-8222-222222222222';
const reqId = 'cccccccc-2222-4222-8222-222222222222';
const root = '/movies/collections/' + id;
const sharedRoot = '/movies/collections/shared';
const share = 'a'.repeat(42) + 'A';
const json = { 'content-type': 'application/json' };
const secret = 'synthetic-session';
const invalid = { status: 400, data: { code: 'ranking.invalid_admission' } };

function invoke(
  path: string,
  method: string,
  body?: string | Uint8Array,
  headers: Record<string, string> = json,
) {
  const raw = '/api' + path;
  const url = new URL(raw, 'http://preview.test');
  const bytes = typeof body === 'string' ? new TextEncoder().encode(body) : body;
  const req = {
    method,
    headers: new Headers(headers),
    body: bytes
      ? new ReadableStream({
          start(controller) {
            controller.enqueue(bytes);
            controller.close();
          },
        })
      : null,
  };
  const res = { headers: new Headers() };
  return {
    res,
    result: (api as unknown as (event: unknown) => Promise<unknown>)({
      url,
      req,
      node: { req: { url: raw } },
      res,
    }),
  };
}
function respond(status: number, raw: string | null) {
  const fetch = vi.fn(async () => new Response(raw, { status }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
beforeEach(() => {
  vi.resetAllMocks();
  auth.session.mockResolvedValue({
    secure: { accessToken: secret },
    user: { generation: 'a', expiresAt: 100 },
  });
  auth.active.mockReturnValue(true);
});
afterEach(() => vi.unstubAllGlobals());

const settings = { admission: 'APPROVAL', pending_count: 50 };
test.each(['movies/collections', 'rankings'])(
  'owner, visitor and queue operations via %s',
  async (route) => {
    const rank = '/' + route + '/' + id;
    const fetch = respond(200, JSON.stringify(settings));
    await expect(invoke(rank + '/settings/admission', 'GET').result).resolves.toEqual(settings);
    await expect(
      invoke(rank + '/settings/admission', 'PUT', '{"confirm":true,"admission":"APPROVAL"}').result,
    ).resolves.toEqual(settings);
    expect(fetch).toHaveBeenLastCalledWith(
      new URL('http://127.0.0.1:18081/api' + rank + '/settings/admission'),
      expect.objectContaining({
        body: '{"admission":"APPROVAL","confirm":true}',
        credentials: 'omit',
        cache: 'no-store',
        headers: { ...json, accept: 'application/json', authorization: 'Bearer ' + secret },
      }),
    );
    respond(200, '{"admission":"INVITATION","state":"NONE"}');
    await expect(invoke(rank + '/admission', 'GET').result).resolves.toEqual({
      admission: 'INVITATION',
      state: 'NONE',
    });
    respond(
      200,
      JSON.stringify([
        { request_id: reqId, display_name: 'Ana', requested_at: '2026-11-29T15:00:00Z' },
      ]),
    );
    await expect(invoke(rank + '/waitlist', 'GET').result).resolves.toEqual([
      { request_id: reqId, display_name: 'Ana', requested_at: '2026-11-29T15:00:00Z' },
    ]);
    respond(202, null);
    await expect(invoke(rank + '/waitlist', 'POST').result).resolves.toBe('');
    respond(204, null);
    await expect(
      invoke(rank + '/waitlist/' + reqId + '/approve', 'POST').result,
    ).resolves.toBeNull();
    await expect(
      invoke(rank + '/waitlist/' + reqId + '/reject', 'POST').result,
    ).resolves.toBeNull();
  },
);

test.each([
  [root + '/settings/admission', ['GET', 'PUT']],
  [root + '/admission', ['GET']],
  [root + '/waitlist', ['GET', 'POST']],
  [root + '/waitlist/' + reqId + '/approve', ['POST']],
  [root + '/waitlist/' + reqId + '/reject', ['POST']],
  [root + '/invitations/email', ['POST']],
  [root + '/settings/share', ['GET']],
  [root + '/settings/share/rotate', ['POST']],
  [sharedRoot + '/admission', ['GET']],
  [sharedRoot + '/waitlist', ['POST']],
  [sharedRoot + '/join', ['POST']],
] as const)('exact method allowlist for %s', (path, methods) => {
  for (const method of ['GET', 'PUT', 'POST', 'HEAD', 'PATCH', 'DELETE', 'OPTIONS'])
    expect(allowedApiPath(path, method)).toBe((methods as readonly string[]).includes(method));
  expect(allowedApiPath(path + '/', 'GET')).toBe(false);
});

test.each([
  '{}',
  '{"admission":"OPEN"}',
  '{"admission":"OPEN","confirm":false}',
  '{"admission":"OPEN","confirm":"true"}',
  '{"admission":"OPEN","confirm":true,"actor":"fake"}',
  '{"admission":"OPEN","confirm":true,"confirm":true}',
  '{"admission":"OPEN","\\u0061dmission":"APPROVAL","confirm":true}',
  '{"admission":"OPEN","confirm":true}{}',
  '{"admission":"open","confirm":true}',
  '{"admission":"UNLISTED","confirm":true}',
  new Uint8Array([0xff]),
])('reject invalid admission body without upstream', async (raw) => {
  const fetch = respond(200, JSON.stringify(settings));
  await expect(invoke(root + '/settings/admission', 'PUT', raw).result).rejects.toMatchObject(
    invalid,
  );
  expect(fetch).not.toHaveBeenCalled();
});

test('bounded body and query, strict raw path and bodyless operations', async () => {
  const fetch = respond(202, null);
  for (const path of [root + '/waitlist?', root + '/waitlist?token=anything'])
    await expect(invoke(path, 'POST').result).rejects.toMatchObject(invalid);
  for (const method of ['GET', 'POST'])
    await expect(invoke(root + '/waitlist', method, ' ').result).rejects.toMatchObject(invalid);
  await expect(
    invoke(root + '/waitlist', 'POST', undefined, { 'content-length': '2' }).result,
  ).rejects.toMatchObject(invalid);
  await expect(
    invoke(root + '/waitlist', 'POST', undefined, { 'transfer-encoding': 'chunked' }).result,
  ).rejects.toMatchObject(invalid);
  await expect(
    invoke(
      root + '/settings/admission',
      'PUT',
      '{"admission":"OPEN","confirm":true}'.padStart(1025, ' '),
    ).result,
  ).rejects.toMatchObject(invalid);
  await expect(invoke('/extra/..' + root + '/waitlist', 'GET').result).rejects.toMatchObject({
    status: 404,
  });
  expect(fetch).not.toHaveBeenCalled();
});

test('email invitation uniform empty 202, normalized bounded string and no actor', async () => {
  const fetch = respond(202, null);
  const path = root + '/invitations/email';
  await expect(invoke(path, 'POST', '{"email":"  OWNER@EXAMPLE.TEST  "}').result).resolves.toBe('');
  expect(fetch).toHaveBeenLastCalledWith(
    expect.any(URL),
    expect.objectContaining({ body: '{"email":"owner@example.test"}' }),
  );
  for (const invalidBody of [
    '{"email":"no-address"}',
    '{"email":"a@example.test","email":"b@example.test"}',
    '{"email":"a@example.test","recipient_code":"secret"}',
    '{"email":"a@example.test","actor":"secret"}',
  ]) {
    await expect(invoke(path, 'POST', invalidBody).result).rejects.toMatchObject(invalid);
  }
  expect(fetch).toHaveBeenCalledTimes(1);
  respond(202, '{"found":true}');
  await expect(invoke(path, 'POST', '{"email":"owner@example.test"}').result).rejects.toMatchObject(
    { status: 502 },
  );
});

test('share settings and confirmed rotation return only exact canonical token', async () => {
  const fetch = respond(200, JSON.stringify({ token: share }));
  await expect(invoke(root + '/settings/share', 'GET').result).resolves.toEqual({ token: share });
  await expect(
    invoke(root + '/settings/share/rotate', 'POST', '{"confirm":true}').result,
  ).resolves.toEqual({ token: share });
  expect(fetch).toHaveBeenCalledTimes(2);
  for (const invalidBody of [
    '{"confirm":false}',
    '{"confirm":true,"old_token":"fake"}',
    '{"confirm":true,"confirm":false}',
  ])
    await expect(
      invoke(root + '/settings/share/rotate', 'POST', invalidBody).result,
    ).rejects.toMatchObject(invalid);
  expect(fetch).toHaveBeenCalledTimes(2);
  respond(200, JSON.stringify({ token: share, extra: 'secret' }));
  await expect(invoke(root + '/settings/share', 'GET').result).rejects.toMatchObject({
    status: 502,
  });
});

test('shared admission and writes use only separate header plus sealed session credential', async () => {
  const fetch = respond(200, '{"admission":"APPROVAL","state":"PENDING"}');
  const headers = {
    'x-moviemux-share': share,
    authorization: 'Bearer untrusted',
    cookie: 'untrusted',
    'x-actor-id': 'untrusted',
  };
  const { result, res } = invoke(sharedRoot + '/admission', 'GET', undefined, headers);
  await expect(result).resolves.toEqual({ admission: 'APPROVAL', state: 'PENDING' });
  expect(res.headers.get('cache-control')).toBe('no-store, private');
  expect(res.headers.get('referrer-policy')).toBe('no-referrer');
  expect(fetch).toHaveBeenLastCalledWith(
    new URL('http://127.0.0.1:18081/api' + sharedRoot + '/admission'),
    expect.objectContaining({
      headers: {
        accept: 'application/json',
        authorization: 'Bearer ' + secret,
        'X-MovieMux-Share': share,
      },
      cache: 'no-store',
      credentials: 'omit',
      body: undefined,
    }),
  );
  respond(202, null);
  await expect(invoke(sharedRoot + '/waitlist', 'POST', undefined, headers).result).resolves.toBe(
    '',
  );
  respond(204, null);
  await expect(invoke(sharedRoot + '/join', 'POST', undefined, headers).result).resolves.toBeNull();
});

test('shared token never accepted in query/path or forwarded to unrelated routes', async () => {
  const fetch = respond(200, '{"admission":"OPEN","state":"NONE"}');
  for (const value of ['', 'wrong', share + ',' + share, 'a'.repeat(43)])
    await expect(
      invoke(sharedRoot + '/admission', 'GET', undefined, { 'x-moviemux-share': value }).result,
    ).rejects.toMatchObject({ status: 404 });
  await expect(
    invoke(sharedRoot + '/admission?token=' + share, 'GET').result,
  ).rejects.toMatchObject({ status: 404 });
  await expect(invoke(sharedRoot + '/' + share + '/admission', 'GET').result).rejects.toMatchObject(
    { status: 404 },
  );
  expect(fetch).not.toHaveBeenCalled();
  await expect(
    invoke(root + '/admission', 'GET', undefined, { 'x-moviemux-share': share }).result,
  ).resolves.toEqual({ admission: 'OPEN', state: 'NONE' });
  expect(fetch.mock.calls[0]?.[1]).toMatchObject({
    headers: { accept: 'application/json', authorization: 'Bearer ' + secret },
  });
  expect(fetch.mock.calls[0]?.[1]?.headers).not.toHaveProperty('X-MovieMux-Share');
  await expect(
    upstreamRequest(root + '/admission', { method: 'GET', shareToken: share }),
  ).rejects.toMatchObject({ status: 404 });
});

test.each([
  '{"admission":"OPEN","pending_count":51}',
  '{"admission":"OPEN","pending_count":1,"pending_count":2}',
  '{"admission":"OPEN","pending_count":1,"email":"secret"}',
  '{"admission":"OPEN","pending_count":1e1}',
])('malformed settings receipt fails closed', async (raw) => {
  respond(200, raw);
  await expect(invoke(root + '/settings/admission', 'GET').result).rejects.toMatchObject({
    status: 502,
  });
});

test.each([
  '{"admission":"OPEN","state":"NONE","name":"private"}',
  '{"admission":"OPEN","state":"NONE","state":"PENDING"}',
  '{"admission":"OPEN","state":"ACTIVE"}',
])('visitor projection rejects extra private fields or ambiguous state', async (raw) => {
  respond(200, raw);
  await expect(invoke(root + '/admission', 'GET').result).rejects.toMatchObject({ status: 502 });
});

test.each([
  JSON.stringify([
    {
      request_id: reqId,
      display_name: 'person@example.test',
      requested_at: '2026-11-29T12:00:00Z',
    },
  ]),
  JSON.stringify([
    {
      request_id: reqId,
      display_name: 'Ana',
      requested_at: '2026-11-29T12:00:00Z',
      email: 'person@example.test',
    },
  ]),
  '[{"request_id":"' +
    reqId +
    '","display_name":"Ana","display_name":"Bee","requested_at":"2026-11-29T12:00:00Z"}]',
])('queue projection rejects private fields', async (raw) => {
  respond(200, raw);
  await expect(invoke(root + '/waitlist', 'GET').result).rejects.toMatchObject({ status: 502 });
});

test('safe error and fresh active generation required after upstream response', async () => {
  respond(409, '{"code":"ranking.waitlist_full"}');
  await expect(invoke(root + '/waitlist', 'POST').result).rejects.toMatchObject({
    status: 409,
    data: { code: 'ranking.waitlist_full' },
  });
  respond(409, '{"code":"ranking.waitlist_full","private":"secret"}');
  const err = await invoke(root + '/waitlist', 'POST').result.catch((e) => e);
  expect(err.status).toBe(409);
  expect(err.data).toBeUndefined();
  respond(200, JSON.stringify(settings));
  auth.active.mockReturnValue(false);
  await expect(invoke(root + '/settings/admission', 'GET').result).rejects.toMatchObject({
    status: 401,
  });
});

test('unlisted visibility is accepted by exact existing settings and creation contracts', async () => {
  const fetch = respond(200, '{"visibility":"UNLISTED"}');
  await expect(
    invoke(root + '/settings/visibility', 'PUT', '{"visibility":"UNLISTED"}').result,
  ).resolves.toEqual({ visibility: 'UNLISTED' });
  expect(fetch).toHaveBeenLastCalledWith(
    expect.any(URL),
    expect.objectContaining({ body: '{"visibility":"UNLISTED"}' }),
  );
  expect(
    rankingRequestBody(
      '/movies/collections',
      'POST',
      '{"name":"Coleção","visibility":"UNLISTED","admission":"APPROVAL"}',
      'application/json',
    ),
  ).toBe('{"name":"Coleção","visibility":"UNLISTED","admission":"APPROVAL"}');
});

test('queue carries only the named earned-badge projection, preserving duplicate/unknown field rejection', async () => {
  const row = { request_id: reqId, display_name: 'Ana', requested_at: '2026-11-29T15:00:00Z' };
  const badge = { highest_level_badge: null, legacy_badge: true };
  respond(200, JSON.stringify([{ ...row, progression_badge: badge }]));
  await expect(invoke(root + '/waitlist', 'GET').result).resolves.toEqual([
    { ...row, progression_badge: badge },
  ]);
  respond(200, JSON.stringify([{ ...row, progression_badge: { ...badge, level: 93 } }]));
  await expect(invoke(root + '/waitlist', 'GET').result).resolves.toEqual([row]);
  respond(200, JSON.stringify([{ ...row, display_name: null, progression_badge: badge }]));
  await expect(invoke(root + '/waitlist', 'GET').result).resolves.toEqual([
    { ...row, display_name: null },
  ]);
  respond(
    200,
    `[{"request_id":"${reqId}","display_name":"Ana","requested_at":"2026-11-29T15:00:00Z","progression_badge":{"highest_level_badge":null,"legacy_badge":true,"legacy_badge":false}}]`,
  );
  await expect(invoke(root + '/waitlist', 'GET').result).rejects.toMatchObject({ status: 502 });
});

test('queue accepts optional scoped avatar with badge, strips redacted or invalid path', async () => {
  const row = { request_id: reqId, display_name: 'Ana', requested_at: '2026-11-29T15:00:00Z' };
  const avatar = '/avatars/75000000-0000-4000-8000-000000000001';
  const badge = { highest_level_badge: null, legacy_badge: true };
  respond(200, JSON.stringify([{ ...row, progression_badge: badge, avatar_url: avatar }]));
  await expect(invoke(root + '/waitlist', 'GET').result).resolves.toEqual([
    { ...row, progression_badge: badge, avatar_url: avatar },
  ]);
  respond(200, JSON.stringify([{ ...row, avatar_url: 'https://external.example/image' }]));
  await expect(invoke(root + '/waitlist', 'GET').result).resolves.toEqual([row]);
  respond(200, JSON.stringify([{ ...row, display_name: null, avatar_url: avatar }]));
  await expect(invoke(root + '/waitlist', 'GET').result).resolves.toEqual([
    { ...row, display_name: null },
  ]);
});
