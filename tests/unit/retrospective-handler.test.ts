import { afterEach, describe, expect, test, vi } from 'vitest';
const kit = vi.hoisted(() => ({
  session: vi.fn(),
  active: vi.fn(),
  bounded: vi.fn(),
  revoke: vi.fn(),
}));
vi.mock('nuxt/server', () => ({
  createError: (v: { status: number; message: string }) => Object.assign(new Error(v.message), v),
  defineEventHandler: (v: unknown) => v,
  useRuntimeConfig: () => ({ apiUpstream: 'https://synthetic.invalid/api/monolith' }),
}));
vi.mock('../../src/server/utils/security', () => ({ fixedUpstream: (s: string) => new URL(s) }));
vi.mock('../../src/server/utils/session', () => ({
  readActiveSession: kit.session,
  isActiveSession: kit.active,
}));
vi.mock('../../src/server/utils/body', () => ({ boundedBody: kit.bounded }));
vi.mock('../../src/server/utils/session-registry', () => ({ revokeSession: kit.revoke }));
import handler, { retrospectiveRequest } from '../../src/server/utils/retrospective-handler';

const year = new Date().getUTCFullYear();
const uuid = '11111111-1111-4111-8111-111111111111';
const blank = {
  year,
  collection_id: null,
  partial: true,
  rating_count: 0,
  film_count: 0,
  rated_round_count: 0,
  estimated_minutes: 0,
  average_rating: null,
  months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, count: 0 })),
  top_films: [],
};
function event(path = '/retrospectives/me', query = 'year=' + year, method = 'GET') {
  return {
    url: new URL('https://frontend.invalid/api' + path + '?' + query),
    req: { method, headers: new Headers() },
    res: { headers: new Headers() },
  } as any;
}
function setup() {
  kit.session
    .mockReset()
    .mockResolvedValue({
      secure: { accessToken: 'synthetic-token' },
      user: { generation: 'synthetic', expiresAt: 1 },
    });
  kit.active.mockReset().mockReturnValue(true);
  kit.bounded.mockReset().mockResolvedValue('');
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
afterEach(() => vi.unstubAllGlobals());
describe('private retrospective BFF', () => {
  test('accepts only canonical GET and explicit bounded UTC year', () => {
    expect(retrospectiveRequest('/retrospectives/me', 'GET', 'year=' + year, year)).toEqual({
      year,
      collection: null,
    });
    expect(
      retrospectiveRequest(
        '/retrospectives/collections/' + uuid,
        'GET',
        'year=' + (year - 9),
        year,
      ),
    ).toEqual({ year: year - 9, collection: uuid });
    for (const q of [
      '',
      'year=0001',
      'year=' + (year + 1),
      'year=' + year + '&year=' + year,
      'year=abcd',
    ])
      expect(retrospectiveRequest('/retrospectives/me', 'GET', q, year)).toBeUndefined();
    expect(
      retrospectiveRequest('/retrospectives/me', 'POST', 'year=' + year, year),
    ).toBeUndefined();
  });
  test('fixed upstream, no-store, bounded response and scope validation', async () => {
    const fetch = setup();
    const e = event();
    fetch.mockResolvedValueOnce(new Response(JSON.stringify(blank), { status: 200 }));
    await expect(handler(e)).resolves.toEqual(blank);
    expect(e.res.headers.get('cache-control')).toBe('no-store, private');
    expect(fetch.mock.calls[0][0].href).toBe(
      'https://synthetic.invalid/api/monolith/retrospectives/me?year=' + year,
    );
    expect(fetch.mock.calls[0][1]).toMatchObject({
      method: 'GET',
      redirect: 'manual',
      cache: 'no-store',
    });
    fetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ ...blank, collection_id: uuid }), { status: 200 }),
    );
    await expect(handler(event())).rejects.toMatchObject({ status: 502 });
    fetch.mockResolvedValueOnce(new Response('x'.repeat(66000), { status: 200 }));
    await expect(handler(event())).rejects.toMatchObject({ status: 502 });
  });
  test('rejects ended session and does not retry rate limits', async () => {
    const fetch = setup();
    kit.active.mockReturnValueOnce(false);
    fetch.mockResolvedValueOnce(new Response(JSON.stringify(blank), { status: 200 }));
    await expect(handler(event())).rejects.toMatchObject({ status: 401 });
    fetch.mockResolvedValueOnce(new Response(null, { status: 429 }));
    await expect(handler(event())).rejects.toMatchObject({ status: 429 });
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
