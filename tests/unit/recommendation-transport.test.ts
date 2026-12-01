import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
const kit = vi.hoisted(() => ({
  active: vi.fn(),
  session: vi.fn(),
  revoke: vi.fn(),
  setStatus: vi.fn(),
  config: {
    apiUpstream: 'http://127.0.0.1:18081/api/monolith',
    public: { tvEnabled: false as unknown },
  },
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

import rootApi from '../../src/server/api/recommendations/index';
import suffixApi from '../../src/server/api/recommendations/[...path]';
import {
  recommendationOperation,
  recommendationQuery,
} from '../../src/server/utils/recommendations';
import {
  readRecommendationDraft,
  readRecommendationItem,
  readRecommendationPage,
  readRecommendationRecipients,
} from '../../src/modules/recommendations/contract';

const recipient = '28a4a317-4772-4f87-9ee2-60b4c68311bb';
const id = 'c5495d9c-714a-4a70-a1cd-41d992b24692';
const second = '6c1d0d65-54f9-4eda-b328-a6675d74bce3';
const counterpart = {
  display_name: 'Outro cinéfilo',
  avatar_url: null,
  progression_badge: { highest_level_badge: 50, legacy_badge: true },
};
const item = {
  recommendation_id: id,
  direction: 'INCOMING',
  counterpart,
  media_type: 'MOVIE',
  tmdb_id: 28,
  title: 'Filme de teste',
  poster_path: '/testing01.jpg',
  message: 'Olá,\nrecomendo este filme 🙂',
  created_at: '2026-11-30T09:10:11.123456789-03:00',
  unread: true,
  response: null,
  responded_at: null,
};
const draft = {
  recipient_id: recipient,
  media_type: 'MOVIE',
  tmdb_id: item.tmdb_id,
  title: item.title,
  poster_path: item.poster_path,
  message: item.message,
};
const page = {
  items: [item],
  next_cursor: null,
};
const jsonHeaders = { 'content-type': 'application/json' };
const fetcher = vi.fn();

function request(
  path: string,
  method = 'GET',
  body?: string,
  headers: Record<string, string> = {},
  rawPath = '/api' + path,
) {
  const responseHeaders = new Headers();
  const api = path.split('?')[0] === '/recommendations' ? rootApi : suffixApi;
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
    node: { req: { originalUrl: rawPath } },
  });
  return { promise, responseHeaders };
}
function reply(body: unknown, status = 200) {
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify(body), { status }));
}
beforeEach(() => {
  fetcher.mockReset();
  kit.config.public.tvEnabled = false;
  kit.session.mockReset();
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

describe('private recommendation transport', () => {
  test('root and suffix routes project only exact participant page and private no-store headers', async () => {
    reply(page);
    const { promise, responseHeaders } = request('/recommendations?direction=INCOMING&limit=20');
    await expect(promise).resolves.toEqual(page);
    expect(responseHeaders.get('cache-control')).toBe('no-store, private');
    expect(responseHeaders.get('pragma')).toBe('no-cache');
    expect(fetcher.mock.calls[0]![0].href).toBe(
      'http://127.0.0.1:18081/api/monolith/recommendations?direction=INCOMING&limit=20',
    );
    expect(fetcher.mock.calls[0]![1]).toMatchObject({
      method: 'GET',
      cache: 'no-store',
      redirect: 'manual',
      headers: { accept: 'application/json', authorization: 'Bearer fixture-token' },
    });
    reply({ items: [{ recipient_id: recipient, ...counterpart }], next_cursor: recipient });
    await expect(request('/recommendations/recipients?limit=1').promise).resolves.toEqual({
      items: [{ recipient_id: recipient, ...counterpart }],
      next_cursor: recipient,
    });
    reply({ count: 2 });
    await expect(request('/recommendations/unread-count').promise).resolves.toEqual({ count: 2 });
  });
  test('authenticated creation confirms exact normalized public media and participant receipt', async () => {
    const outgoing = { ...item, direction: 'OUTGOING', unread: false };
    reply(outgoing, 201);
    const response = request(
      '/recommendations',
      'POST',
      JSON.stringify({
        ...draft,
        title: '  Filme de teste  ',
        message: item.message + ' ',
      }),
      jsonHeaders,
    );
    await expect(response.promise).resolves.toEqual(outgoing);
    expect(kit.setStatus).toHaveBeenCalledWith(expect.anything(), 201);
    expect(JSON.parse(fetcher.mock.calls[0]![1].body)).toEqual(draft);
    expect(response.responseHeaders.get('cache-control')).toBe('no-store, private');
    expect(fetcher.mock.calls[0]![1].headers).toEqual({
      accept: 'application/json',
      authorization: 'Bearer fixture-token',
      'content-type': 'application/json',
    });
  });
  test('read is bodyless and response confirms the exact incoming id and text', async () => {
    fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect(request('/recommendations/' + id + '/read', 'POST').promise).resolves.toBeNull();
    expect(kit.setStatus).toHaveBeenCalledWith(expect.anything(), 204);
    expect(fetcher.mock.calls[0]![1].body).toBeUndefined();
    const replied = {
      ...item,
      unread: false,
      response: 'Obrigado!',
      responded_at: '2026-11-30T23:50:00Z',
    };
    reply(replied);
    await expect(
      request(
        '/recommendations/' + id + '/respond',
        'POST',
        JSON.stringify({ response: ' Obrigado! ' }),
        jsonHeaders,
      ).promise,
    ).resolves.toEqual(replied);
    expect(JSON.parse(fetcher.mock.calls[1]![1].body)).toEqual({ response: 'Obrigado!' });
  });
  test('rejects unknown routes and unsupported methods before forwarding', async () => {
    for (const [path, method] of [
      ['/recommendations', 'DELETE'],
      ['/recommendations/recipients', 'POST'],
      ['/recommendations/' + id, 'GET'],
      ['/recommendations/' + id + '/respond', 'GET'],
      ['/recommendations/' + id + '/read/', 'POST'],
      ['/recommendations/admin', 'GET'],
    ]) {
      await expect(request(path!, method!).promise).rejects.toMatchObject({ status: 404 });
    }
    await expect(
      request(
        '/recommendations/recipients',
        'GET',
        undefined,
        {},
        '/api/recommendations/%72ecipients',
      ).promise,
    ).rejects.toMatchObject({ status: 404 });
    expect(fetcher).not.toHaveBeenCalled();
  });
  test('rejects duplicate, invalid and unexpected query values, bodies or prefetch', async () => {
    for (const path of [
      '/recommendations',
      '/recommendations?direction=incoming',
      '/recommendations?direction=INCOMING&direction=OUTGOING',
      '/recommendations?direction=INCOMING&limit=0',
      '/recommendations?direction=INCOMING&limit=51',
      '/recommendations?direction=INCOMING&limit=01',
      '/recommendations?direction=INCOMING&after=invalid',
      '/recommendations?direction=INCOMING&recipient_id=' + recipient,
      '/recommendations/recipients?direction=INCOMING',
      '/recommendations/unread-count?limit=1',
      '/recommendations/recipients?',
    ]) {
      await expect(request(path).promise).rejects.toMatchObject({ status: 400 });
    }
    await expect(request('/recommendations/recipients', 'GET', 'x').promise).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      request('/recommendations/' + id + '/read', 'POST', '{}', jsonHeaders).promise,
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      request('/recommendations/unread-count', 'GET', undefined, { purpose: 'prefetch' }).promise,
    ).rejects.toMatchObject({ status: 400 });
    expect(fetcher).not.toHaveBeenCalled();
  });
  test('validates bounded exact flat body and lexical integer tokens', async () => {
    const invalid = [
      { ...draft, account_id: recipient },
      { ...draft, recipient_id: 'not-a-uuid' },
      { ...draft, media_type: 'OTHER' },
      { ...draft, tmdb_id: 0 },
      { ...draft, tmdb_id: 2147483648 },
      { ...draft, title: ' ' },
      { ...draft, title: 'x'.repeat(151) },
      { ...draft, poster_path: 'https://fixture.invalid/image.jpg' },
      { ...draft, poster_path: '/path/one.jpg' },
      { ...draft, message: 'x'.repeat(501) },
      { ...draft, message: '\u0000' },
      { ...draft, message: undefined },
    ].map((v) => JSON.stringify(v));
    invalid.push(
      JSON.stringify(draft).replace('"tmdb_id":28', '"tmdb_id":28.0'),
      JSON.stringify(draft).replace('"title":', '"title":"first","title":'),
      JSON.stringify(draft).replace('"title":', '"title":"first","titl\\u0065":'),
      JSON.stringify(draft) + '{}',
      ' '.repeat(17000),
    );
    for (const body of invalid) {
      await expect(
        request('/recommendations', 'POST', body, jsonHeaders).promise,
      ).rejects.toMatchObject({ status: 400 });
    }
    await expect(
      request('/recommendations', 'POST', JSON.stringify(draft), {
        'content-type': 'text/plain',
      }).promise,
    ).rejects.toMatchObject({ status: 400 });
    for (const body of [
      { response: '' },
      { response: ' ' },
      { response: 'x'.repeat(501) },
      { response: 'valid', sender_id: recipient },
    ]) {
      await expect(
        request('/recommendations/' + id + '/respond', 'POST', JSON.stringify(body), jsonHeaders)
          .promise,
      ).rejects.toMatchObject({ status: 400 });
    }
    expect(fetcher).not.toHaveBeenCalled();
  });
  test('rejects unconfirmed mutation and private data in upstream success projection', async () => {
    for (const unexpected of [
      { ...item, direction: 'OUTGOING', unread: false, tmdb_id: 123 },
      { ...item, direction: 'OUTGOING', unread: false, title: 'wrong' },
      {
        ...item,
        direction: 'OUTGOING',
        unread: false,
        response: 'unexpected',
        responded_at: item.created_at,
      },
      { ...item, direction: 'OUTGOING', unread: false, private_collection_id: recipient },
      {
        ...item,
        direction: 'OUTGOING',
        unread: false,
        counterpart: { ...counterpart, email: 'fixture@invalid' },
      },
    ]) {
      reply(unexpected, 201);
      await expect(
        request('/recommendations', 'POST', JSON.stringify(draft), jsonHeaders).promise,
      ).rejects.toMatchObject({ status: 502 });
    }
    reply({ ...item, direction: 'OUTGOING', unread: false }, 200);
    await expect(
      request('/recommendations', 'POST', JSON.stringify(draft), jsonHeaders).promise,
    ).rejects.toMatchObject({ status: 502 });
    reply({ ...item, unread: false, response: 'different', responded_at: item.created_at });
    await expect(
      request('/recommendations/' + id + '/respond', 'POST', '{"response":"expected"}', jsonHeaders)
        .promise,
    ).rejects.toMatchObject({ status: 502 });
  });
  test('rejects upstream duplicate nested keys, oversized pages and wrong direction', async () => {
    const nestedDuplicate = JSON.stringify(page).replace(
      '"legacy_badge":true',
      '"legacy_badge":true,"legacy_badge":false',
    );
    fetcher.mockResolvedValueOnce(new Response(nestedDuplicate));
    await expect(request('/recommendations?direction=INCOMING').promise).rejects.toMatchObject({
      status: 502,
    });
    for (const unexpected of [
      { ...page, items: [{ ...item, direction: 'OUTGOING' }] },
      { ...page, items: [item, item] },
      {
        ...page,
        items: [
          {
            ...item,
            counterpart: {
              ...counterpart,
              progression_badge: { highest_level_badge: 55, legacy_badge: true },
            },
          },
        ],
      },
      {
        ...page,
        items: [
          {
            ...item,
            counterpart: { ...counterpart, avatar_url: 'https://fixture.invalid/file.png' },
          },
        ],
      },
      { ...page, next_cursor: second },
      { ...page, items: [{ ...item, responded_at: item.created_at }] },
      { ...page, items: [{ ...item, created_at: 'today' }] },
      { ...page, items: [{ ...item, vote: 0 }] },
      { ...page, items: [{ ...item, recommendation_id: second }, item] },
    ]) {
      reply(unexpected);
      await expect(
        request('/recommendations?direction=INCOMING&limit=1').promise,
      ).rejects.toMatchObject({ status: 502 });
    }
    reply({ count: -1 });
    await expect(request('/recommendations/unread-count').promise).rejects.toMatchObject({
      status: 502,
    });
    fetcher.mockResolvedValueOnce(new Response(' '.repeat(513 * 1024)));
    await expect(request('/recommendations/unread-count').promise).rejects.toMatchObject({
      status: 502,
    });
  });
  test('requires current active identity, sanitizes upstream denial and invalidates expired session', async () => {
    kit.session.mockRejectedValueOnce({ status: 401 });
    await expect(request('/recommendations?direction=INCOMING').promise).rejects.toMatchObject({
      status: 401,
    });
    expect(fetcher).not.toHaveBeenCalled();
    for (const [status, code] of [
      [400, 'recommendation.invalid_request'],
      [404, 'recommendation.not_found'],
      [409, 'recommendation.already_responded'],
      [429, 'recommendation.rate_limit'],
    ]) {
      reply({ code: 'untrusted internal detail', message: 'private email' }, status as number);
      await expect(
        request('/recommendations/' + id + '/respond', 'POST', '{"response":"x"}', jsonHeaders)
          .promise,
      ).rejects.toMatchObject({ status, data: { code }, message: 'Recommendation unavailable' });
    }
    reply({ secret: 'ignored' }, 401);
    await expect(request('/recommendations/unread-count').promise).rejects.toMatchObject({
      status: 401,
    });
    expect(kit.revoke).toHaveBeenCalledWith('g', 1000);
    reply(page);
    kit.active.mockReturnValueOnce(false);
    await expect(request('/recommendations?direction=INCOMING').promise).rejects.toMatchObject({
      status: 401,
    });
    expect(kit.revoke).toHaveBeenCalledTimes(2);
  });
  test('does not follow redirects or display arbitrary upstream data', async () => {
    fetcher.mockResolvedValueOnce(
      new Response(null, { status: 302, headers: { location: 'https://fixture.invalid/' } }),
    );
    await expect(request('/recommendations/unread-count').promise).rejects.toMatchObject({
      status: 502,
    });
    reply({ sensitive: 'error' }, 500);
    await expect(request('/recommendations/unread-count').promise).rejects.toMatchObject({
      status: 502,
      message: 'Recommendation unavailable',
    });
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});

describe('shared recommendation contract', () => {
  test('supports 500 Unicode codepoints, blanks normalize only optional text, and strict media range', () => {
    expect(readRecommendationDraft({ ...draft, message: '🙂'.repeat(500) })?.message).toBe(
      '🙂'.repeat(500),
    );
    expect(readRecommendationDraft({ ...draft, message: '🙂'.repeat(501) })).toBeUndefined();
    expect(readRecommendationDraft({ ...draft, message: '  ' })?.message).toBeNull();
    expect(readRecommendationItem(item)).toEqual(item);
  });
  test('validates pages and exact direction independently in browser', () => {
    expect(readRecommendationPage(page, 'OUTGOING')).toBeUndefined();
    expect(readRecommendationPage(page, 'INCOMING', 20, id)).toBeUndefined();
    expect(readRecommendationRecipients({ items: [], next_cursor: recipient })).toBeUndefined();
    expect(
      readRecommendationRecipients({
        items: [{ recipient_id: recipient, ...counterpart, email: 'untrusted@invalid' }],
        next_cursor: null,
      }),
    ).toBeUndefined();
    expect(
      readRecommendationItem({
        ...item,
        counterpart: { ...counterpart, display_name: 'private@invalid' },
      }),
    ).toBeUndefined();
    expect(
      recommendationQuery(recommendationOperation('/recommendations/recipients', 'GET')!),
    ).toEqual({
      query: '',
      limit: 20,
    });
  });
});

test('TV sends are denied before upstream when off; historical TV records remain readable and markable', async () => {
  for (const value of [undefined, false, 'false', 'yes', 1]) {
    kit.config.public.tvEnabled = value;
    const result = request(
      '/recommendations',
      'POST',
      JSON.stringify({ ...draft, media_type: 'TV' }),
      jsonHeaders,
    );
    await expect(result.promise).rejects.toMatchObject({
      status: 503,
      data: { code: 'recommendation.tv_disabled' },
    });
    expect(result.responseHeaders.get('cache-control')).toBe('no-store, private');
  }
  expect(fetcher).not.toHaveBeenCalled();
  reply({ items: [{ ...item, media_type: 'TV' }], next_cursor: null });
  await expect(request('/recommendations?direction=INCOMING').promise).resolves.toEqual({
    items: [{ ...item, media_type: 'TV' }],
    next_cursor: null,
  });
  fetcher.mockResolvedValueOnce(new Response(null, { status: 204 }));
  await expect(request('/recommendations/' + id + '/read', 'POST').promise).resolves.toBeNull();
  reply({
    ...item,
    media_type: 'TV',
    unread: false,
    response: 'Confirmed relationship',
    responded_at: item.created_at,
  });
  await expect(
    request(
      '/recommendations/' + id + '/respond',
      'POST',
      '{"response":"Confirmed relationship"}',
      jsonHeaders,
    ).promise,
  ).resolves.toMatchObject({ media_type: 'TV', response: 'Confirmed relationship' });
  reply({ ...item, media_type: 'TV', unread: false, direction: 'OUTGOING' }, 201);
  kit.config.public.tvEnabled = true;
  await expect(
    request('/recommendations', 'POST', JSON.stringify({ ...draft, media_type: 'TV' }), jsonHeaders)
      .promise,
  ).resolves.toMatchObject({ media_type: 'TV', direction: 'OUTGOING' });
  expect(fetcher).toHaveBeenCalledTimes(4);
});
