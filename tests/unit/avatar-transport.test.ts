import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
const kit = vi.hoisted(() => ({
  flag: undefined as unknown,
  session: vi.fn(),
  active: vi.fn(),
  revoke: vi.fn(),
}));
vi.mock('nuxt/server', () => ({
  defineEventHandler: (handler: unknown) => handler,
  createError: (value: { status: number; message: string }) =>
    Object.assign(new Error(value.message), value),
  useRuntimeConfig: () => ({
    apiUpstream: 'http://127.0.0.1:18081/api/monolith',
    public: { profileAvatarEnabled: kit.flag },
  }),
}));
vi.mock('../../src/server/utils/session', () => ({
  readActiveSession: kit.session,
  isActiveSession: kit.active,
}));
vi.mock('../../src/server/utils/session-registry', () => ({ revokeSession: kit.revoke }));
import own from '../../src/server/api/user/avatar';
import image from '../../src/server/api/avatars/[...path]';
import {
  AVATAR_INPUT_LIMIT,
  AVATAR_MIME_TYPES,
  avatarFeatureEnabled,
  avatarProjection,
  avatarSource,
  readAvatarState,
  validateAvatarFile,
  validAvatarDimensions,
} from '../../src/modules/profile/avatar/contract';
import { readRecommendationRecipient } from '../../src/modules/recommendations/contract';
import {
  readFriendshipItem,
  readFriendshipUsernameResult,
} from '../../src/modules/friendships/contract';

const path = '/avatars/28a4a317-4772-4f87-9ee2-60b4c68311bb';
const state = { enabled: true, avatar_url: path };
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xd9]);
const fetcher = vi.fn();
function request(
  p: string,
  method = 'GET',
  bytes?: Uint8Array,
  headers: Record<string, string> = {},
  raw = '/api' + p,
) {
  const responseHeaders = new Headers();
  const api = p.startsWith('/avatars/') ? image : own;
  const promise = (api as unknown as (event: unknown) => Promise<unknown>)({
    url: new URL('/api' + p, 'http://fixture.test'),
    req: {
      method,
      headers: new Headers(headers),
      body:
        bytes === undefined
          ? null
          : new ReadableStream({
              start(c) {
                c.enqueue(bytes);
                c.close();
              },
            }),
    },
    res: { headers: responseHeaders },
    node: { req: { originalUrl: raw } },
  });
  return { promise, responseHeaders };
}
function reply(value: unknown, status = 200) {
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify(value), { status }));
}
beforeEach(() => {
  kit.flag = true;
  kit.session.mockReset().mockResolvedValue({
    user: { generation: 'g', expiresAt: 1000 },
    secure: { accessToken: 'fixture-token' },
  });
  kit.active.mockReturnValue(true);
  kit.revoke.mockReset();
  fetcher.mockReset();
  vi.stubGlobal('fetch', fetcher);
});
afterEach(() => vi.unstubAllGlobals());
describe('private avatar transport', () => {
  test('default off returns disabled own state, rejects mutation/image, makes no upstream request', async () => {
    for (const flag of [undefined, null, false, 'false', 'TRUE', 1]) {
      kit.flag = flag;
      await expect(request('/user/avatar').promise).resolves.toEqual({
        enabled: false,
        avatar_url: null,
      });
      await expect(
        request('/user/avatar', 'PUT', jpeg, { 'content-type': 'image/jpeg' }).promise,
      ).rejects.toMatchObject({ status: 503, data: { code: 'avatar.disabled' } });
      await expect(request('/user/avatar', 'DELETE').promise).rejects.toMatchObject({
        status: 503,
      });
      await expect(request(path).promise).rejects.toMatchObject({ status: 404 });
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
  test('reads authoritative own state and strips external/upstream metadata', async () => {
    reply(state);
    const result = request('/user/avatar');
    await expect(result.promise).resolves.toEqual(state);
    expect(result.responseHeaders.get('cache-control')).toBe('no-store, private');
    expect(fetcher.mock.calls[0]![0].href).toBe('http://127.0.0.1:18081/api/monolith/user/avatar');
    expect(fetcher.mock.calls[0]![1]).toMatchObject({
      method: 'GET',
      cache: 'no-store',
      redirect: 'manual',
      headers: { accept: 'application/json', authorization: 'Bearer fixture-token' },
    });
    reply({ enabled: false, avatar_url: null });
    await expect(request('/user/avatar').promise).resolves.toEqual({
      enabled: false,
      avatar_url: null,
    });
    for (const invalid of [
      { ...state, object_key: 'private' },
      { ...state, avatar_url: 'https://fixture.invalid/signed?secret=x' },
      { enabled: false, avatar_url: path },
      { enabled: true },
      { ...state, avatar_url: path + '?token=x' },
    ]) {
      reply(invalid);
      await expect(request('/user/avatar').promise).rejects.toMatchObject({ status: 502 });
    }
    fetcher.mockResolvedValueOnce(
      new Response('{"enabled":true,"avatar_url":null,"avatar_\\u0075rl":null}'),
    );
    await expect(request('/user/avatar').promise).rejects.toMatchObject({ status: 502 });
  });
  test('accepts only exact bounded binary upload MIME and confirms server receipt', async () => {
    for (const mime of AVATAR_MIME_TYPES) {
      reply(state);
      const result = request('/user/avatar', 'PUT', jpeg, {
        'content-type': mime,
        'content-length': String(jpeg.length),
      });
      await expect(result.promise).resolves.toEqual(state);
      expect(result.responseHeaders.get('cache-control')).toBe('no-store, private');
      expect(fetcher.mock.calls.at(-1)![1]).toMatchObject({
        method: 'PUT',
        body: jpeg,
        headers: {
          authorization: 'Bearer fixture-token',
          accept: 'application/json',
          'content-type': mime,
        },
      });
    }
    reply({ enabled: true, avatar_url: null });
    await expect(
      request('/user/avatar', 'PUT', jpeg, { 'content-type': 'image/jpeg' }).promise,
    ).rejects.toMatchObject({ status: 502 });
    reply({ enabled: true, avatar_url: null });
    await expect(request('/user/avatar', 'DELETE').promise).resolves.toEqual({
      enabled: true,
      avatar_url: null,
    });
    expect(fetcher.mock.calls.at(-1)![1].body).toBeUndefined();
  });
  test('rejects oversized, empty, unsupported, malformed or broad requests before forwarding', async () => {
    for (const mime of [
      'image/svg+xml',
      'text/plain',
      'multipart/form-data',
      'image/png;charset=utf-8',
      '',
    ]) {
      await expect(
        request('/user/avatar', 'PUT', jpeg, { 'content-type': mime }).promise,
      ).rejects.toMatchObject({ status: 400 });
    }
    await expect(
      request('/user/avatar', 'PUT', jpeg, {
        'content-type': 'image/jpeg',
        'content-encoding': 'gzip',
      }).promise,
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      request('/user/avatar', 'PUT', undefined, { 'content-type': 'image/jpeg' }).promise,
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      request('/user/avatar', 'PUT', jpeg, {
        'content-type': 'image/jpeg',
        'content-length': '1000001',
      }).promise,
    ).rejects.toMatchObject({ status: 413 });
    await expect(
      request('/user/avatar', 'PUT', new Uint8Array(AVATAR_INPUT_LIMIT + 1), {
        'content-type': 'image/jpeg',
      }).promise,
    ).rejects.toMatchObject({ status: 413 });
    await expect(request('/user/avatar', 'DELETE', jpeg).promise).rejects.toMatchObject({
      status: 400,
    });
    await expect(request('/user/avatar?request=other').promise).rejects.toMatchObject({
      status: 400,
    });
    await expect(request(path + '?x=1').promise).rejects.toMatchObject({ status: 400 });
    await expect(request(path, 'POST').promise).rejects.toMatchObject({ status: 404 });
    await expect(
      request(path, 'GET', undefined, { purpose: 'prefetch' }).promise,
    ).rejects.toMatchObject({ status: 400 });
    expect(fetcher).not.toHaveBeenCalled();
  });
  test('serves only bounded same-session JPEG bytes and sanitized private headers', async () => {
    fetcher.mockResolvedValueOnce(
      new Response(jpeg, {
        headers: {
          'content-type': 'image/jpeg',
          'content-disposition': 'unsafe',
          'set-cookie': 'raw=credential',
        },
      }),
    );
    const result = (await request(path).promise) as Response;
    expect(result).toBeInstanceOf(Response);
    expect(result.headers.get('content-type')).toBe('image/jpeg');
    expect(result.headers.get('cache-control')).toBe('no-store, private');
    expect(result.headers.get('x-content-type-options')).toBe('nosniff');
    expect(result.headers.get('content-disposition')).toBeNull();
    expect(result.headers.get('set-cookie')).toBeNull();
    expect(new Uint8Array(await result.arrayBuffer())).toEqual(jpeg);
    expect(fetcher.mock.calls[0]![0].href).toBe('http://127.0.0.1:18081/api/monolith' + path);
    expect(fetcher.mock.calls[0]![1].headers).toEqual({
      accept: 'image/jpeg',
      authorization: 'Bearer fixture-token',
    });
    for (const response of [
      new Response(jpeg, { headers: { 'content-type': 'image/png' } }),
      new Response(new Uint8Array(65537), { headers: { 'content-type': 'image/jpeg' } }),
      new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } }),
      new Response(null, { status: 302, headers: { location: 'https://fixture.invalid' } }),
    ]) {
      fetcher.mockResolvedValueOnce(response);
      await expect(request(path).promise).rejects.toMatchObject({ status: 502 });
    }
    reply({ code: 'private detail' }, 404);
    await expect(request(path).promise).rejects.toMatchObject({ status: 404 });
  });
  test('anonymous denial and stale session prevent private bytes; known errors only', async () => {
    kit.session.mockRejectedValueOnce({ status: 401 });
    await expect(request(path).promise).rejects.toMatchObject({ status: 401 });
    expect(fetcher).not.toHaveBeenCalled();
    fetcher.mockResolvedValueOnce(
      new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } }),
    );
    kit.active.mockReturnValueOnce(false);
    await expect(request(path).promise).rejects.toMatchObject({ status: 401 });
    expect(kit.revoke).toHaveBeenCalledWith('g', 1000);
    for (const [status, code] of [
      [400, 'avatar.invalid_image'],
      [413, 'avatar.too_large'],
      [503, 'avatar.unavailable'],
      [429, 'avatar.rate_limit'],
    ]) {
      reply({ code }, status as number);
      await expect(
        request('/user/avatar', 'PUT', jpeg, { 'content-type': 'image/jpeg' }).promise,
      ).rejects.toMatchObject({ status, data: { code } });
    }
    reply({ code: 'avatar.rate_limit', secret: 'private' }, 429);
    await expect(
      request('/user/avatar', 'PUT', jpeg, { 'content-type': 'image/jpeg' }).promise,
    ).rejects.toMatchObject({ status: 502 });
    reply({ code: 'avatar.unavailable', secret: 'private' }, 503);
    await expect(
      request('/user/avatar', 'PUT', jpeg, { 'content-type': 'image/jpeg' }).promise,
    ).rejects.not.toHaveProperty('data');
  });
});
describe('avatar client projection and selection', () => {
  test('bounds original bytes and exact raster types, handles absent browser MIME without SVG', () => {
    expect(avatarFeatureEnabled('true')).toBe(true);
    expect(avatarFeatureEnabled('yes')).toBe(false);
    for (const mime of AVATAR_MIME_TYPES)
      expect(validateAvatarFile({ name: 'photo', size: 1_000_000, type: mime })).toEqual({ mime });
    expect(validateAvatarFile({ name: 'photo.avif', size: 10, type: '' })).toEqual({
      mime: 'image/avif',
    });
    expect(validateAvatarFile({ name: 'photo.bmp', size: 10, type: 'image/x-ms-bmp' })).toEqual({
      mime: 'image/bmp',
    });
    for (const [size, error] of [
      [0, 'size'],
      [1000001, 'size'],
    ])
      expect(
        validateAvatarFile({ name: 'file.jpeg', size: size as number, type: 'image/jpeg' }),
      ).toEqual({ error });
    expect(validateAvatarFile({ name: 'file.svg', size: 1, type: 'image/svg+xml' })).toEqual({
      error: 'type',
    });
    expect(validAvatarDimensions(4000, 4000)).toBe(true);
    expect(validAvatarDimensions(4096, 4096)).toBe(false);
    expect(validAvatarDimensions(4097, 1)).toBe(false);
  });
  test('opaque path only; prior null projections and authorized identity paths retained', () => {
    expect(avatarSource(path)).toBe('/api' + path);
    expect(avatarProjection(null)).toBeNull();
    for (const bad of [
      'https://fixture.invalid/photo.jpg',
      '/api' + path,
      path + '?secret=1',
      path + '/child',
      '//avatars/' + path.split('/').at(-1),
    ])
      expect(avatarSource(bad)).toBeUndefined();
    expect(readAvatarState(state)).toEqual(state);
    const identity = { display_name: 'Synthetic Peer', avatar_url: path, progression_badge: null };
    const recipient = 'c5495d9c-714a-4a70-a1cd-41d992b24692';
    expect(readRecommendationRecipient({ ...identity, recipient_id: recipient })).toMatchObject({
      avatar_url: path,
    });
    expect(
      readFriendshipItem({
        ...identity,
        friendship_id: recipient,
        created_at: '2026-12-01T00:00:00Z',
      }),
    ).toMatchObject({ avatar_url: path });
    expect(readFriendshipUsernameResult({ ...identity, username: 'peer.qa' })).toMatchObject({
      avatar_url: path,
    });
    expect(
      readFriendshipUsernameResult({
        ...identity,
        username: 'peer.qa',
        avatar_url: 'https://fixture.invalid',
      }),
    ).toBeUndefined();
  });
});
