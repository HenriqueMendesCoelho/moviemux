import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { isTvEnabled, isTvPage } from '../../src/core/tv-availability';
import { defineNuxtRouteMiddleware, useRuntimeConfig } from './nuxt-stubs';

const kit = vi.hoisted(() => ({
  flag: undefined as unknown,
  session: vi.fn(),
  upstream: vi.fn(),
  status: vi.fn(),
}));
const error = (value: { status?: number; statusCode?: number; message?: string }) =>
  Object.assign(new Error(value.message), value);
vi.mock('nuxt/server', () => ({
  defineEventHandler: (handler: unknown) => handler,
  createError: (value: { status?: number; message?: string }) =>
    Object.assign(new Error(value.message), value),
  setResponseStatus: kit.status,
  useRuntimeConfig: () => ({ public: { tvEnabled: kit.flag } }),
}));
vi.mock('../../src/server/utils/session', () => ({ readActiveSession: kit.session }));
vi.mock('../../src/server/utils/upstream', () => ({ upstreamRequest: kit.upstream }));
import tvApi from '../../src/server/api/tv/[...path]';
const tvRoot = '/api/tv/collections';
const id = '28a4a317-4772-4f87-9ee2-60b4c68311bb';
function request(path: string, method = 'GET') {
  return (tvApi as unknown as (event: unknown) => Promise<unknown>)({
    url: new URL(path, 'http://fixture.test'),
    req: { method, headers: new Headers(), body: null },
    res: { headers: new Headers() },
    node: { req: { originalUrl: path } },
  });
}
beforeEach(() => {
  kit.flag = undefined;
  kit.session.mockReset().mockResolvedValue({ secure: { accessToken: 'fixture-token' } });
  kit.upstream.mockReset();
});
afterEach(() => vi.stubGlobal('useRuntimeConfig', useRuntimeConfig));
describe('TV availability defaults off', () => {
  test.each([undefined, null, false, 'false', 'TRUE', '1', ' true ', 1, {}, []])(
    'does not infer enabled from %s',
    (value) => {
      expect(isTvEnabled(value)).toBe(false);
    },
  );
  test.each([true, 'true'])('requires exact %s', (value) => expect(isTvEnabled(value)).toBe(true));
  test('recognizes all TV routes without intercepting movie/provider paths', () => {
    for (const name of ['tv-collections', 'tv-collection', 'tv-entry'])
      expect(isTvPage({ name })).toBe(true);
    for (const path of ['/tv', '/tv/collections', '/TV/collections/' + id])
      expect(isTvPage({ path })).toBe(true);
    for (const path of ['/movies/collections', '/tv-other', '/recommendations', '/movie/discover'])
      expect(isTvPage({ path })).toBe(false);
  });
  test('direct SSR/SPA route guard aborts before TV page setup and leaves film routes untouched', async () => {
    vi.stubGlobal('defineNuxtRouteMiddleware', defineNuxtRouteMiddleware);
    vi.stubGlobal('useRuntimeConfig', () => ({ public: { tvEnabled: kit.flag } }));
    const abort = vi.fn();
    vi.stubGlobal('abortNavigation', abort);
    vi.stubGlobal('createError', error);
    const { default: guard } = await import('../../src/middleware/00.tv-availability.global');
    const route = (path: string, name?: string) => ({ path, name }) as Parameters<typeof guard>[0];
    for (const path of [
      '/tv',
      '/tv/collections',
      '/tv/collections/' + id,
      '/tv/collections/' + id + '/' + id,
    ]) {
      guard(route(path), route('/movies/collections'));
      expect(abort).toHaveBeenLastCalledWith(expect.objectContaining({ statusCode: 404 }));
    }
    abort.mockClear();
    guard(route('/recommendations'), route('/tv/collections'));
    expect(abort).not.toHaveBeenCalled();
    kit.flag = 'true';
    guard(route('/tv/collections'), route('/movies/collections'));
    expect(abort).not.toHaveBeenCalled();
  });
  test('TV BFF returns 404 without session or upstream access when unavailable', async () => {
    for (const value of [undefined, false, 'false', 'yes']) {
      kit.flag = value;
      await expect(request(tvRoot)).rejects.toMatchObject({ status: 404 });
      await expect(request(tvRoot + '/' + id + '/join', 'POST')).rejects.toMatchObject({
        status: 404,
      });
      await expect(request('/api/tv/catalog/search?query=series')).rejects.toMatchObject({
        status: 404,
      });
    }
    expect(kit.session).not.toHaveBeenCalled();
    expect(kit.upstream).not.toHaveBeenCalled();
    kit.flag = 'true';
    kit.upstream.mockResolvedValue({ status: 200, data: { items: [], next_cursor: null } });
    await expect(request(tvRoot)).resolves.toEqual({ items: [], next_cursor: null });
    expect(kit.session).toHaveBeenCalledOnce();
    expect(kit.upstream).toHaveBeenCalledOnce();
  });
});
