import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('nuxt/server', () => ({
  createError: (options: { status: number; message: string; data?: unknown }) =>
    Object.assign(new Error(options.message), options),
  useRuntimeConfig: () => ({ apiUpstream: 'http://127.0.0.1:18081/api' }),
}));
import {
  allowedApiPath,
  assertRankingReadQuery,
  upstreamRequest,
} from '../../src/server/utils/upstream';
import { rankingRequestBody } from '../../src/server/utils/ranking-requests';
import {
  discordBackfillBatches,
  discordBackfillPage,
  discordBackfillRequest,
  discordBackfillResult,
  eligibleDiscordBackfill,
} from '../../src/modules/ranking/utils/discordBackfillContract';

const id = (n: number) => `aaaaaaaa-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const rank = id(1),
  revision = id(2),
  entry = id(3),
  round = id(4),
  other = id(5);
const path = `/movies/collections/${rank}/integrations/discord/backfill`;
const request = { revision, mode: 'SEND_MISSING' as const, roundIds: [round] };
const page = {
  revision,
  dispatchEnabled: true,
  items: [
    {
      roundId: round,
      entryId: entry,
      title: 'Synthetic',
      roundNumber: 1,
      status: 'CONCEALED' as const,
    },
  ],
  nextAfter: null,
};
afterEach(() => vi.unstubAllGlobals());

describe('Discord history BFF and client contract', () => {
  it('allows only contextual GET/POST and exact bounded preview query', () => {
    expect(allowedApiPath(path, 'GET')).toBe(true);
    expect(allowedApiPath(path, 'POST')).toBe(true);
    expect(allowedApiPath(path, 'PATCH')).toBe(false);
    expect(allowedApiPath('/public' + path, 'GET')).toBe(false);
    expect(allowedApiPath(path.replace(rank, 'bad'), 'POST')).toBe(false);
    expect(() =>
      assertRankingReadQuery(
        path,
        'GET',
        new URLSearchParams({ limit: '50', after: round, entryId: entry }),
      ),
    ).not.toThrow();
    for (const query of [
      'limit=51',
      'limit=0',
      'limit=1&limit=2',
      'after=bad',
      'actor=' + rank,
      'entryId=bad',
    ])
      expect(() => assertRankingReadQuery(path, 'GET', new URLSearchParams(query))).toThrow();
    expect(() => assertRankingReadQuery(path, 'POST', new URLSearchParams('limit=50'))).toThrow();
  });
  it('validates bounded unique UUID selection and rejects unrelated data', () => {
    expect(
      JSON.parse(rankingRequestBody(path, 'POST', JSON.stringify(request), 'application/json')!),
    ).toEqual(request);
    for (const invalid of [
      { ...request, webhookUrl: 'synthetic' },
      { ...request, actor: rank },
      { ...request, roundIds: [] },
      { ...request, roundIds: [round, round.toUpperCase()] },
      { ...request, roundIds: Array.from({ length: 51 }, (_, i) => id(i + 10)) },
      { ...request, mode: 'FORCE' },
    ])
      expect(() =>
        rankingRequestBody(path, 'POST', JSON.stringify(invalid), 'application/json'),
      ).toThrow();
    expect(() =>
      rankingRequestBody(path, 'GET', JSON.stringify(request), 'application/json'),
    ).toThrow();
    expect(() => discordBackfillRequest({ ...request, revision: 'bad' })).toThrow();
  });
  it('rejects hidden metadata, credential-bearing fields, malformed cursors and foreign entry IDs', () => {
    expect(discordBackfillPage(page, { entryId: entry })).toEqual(page);
    expect(() => discordBackfillPage({ ...page, webhookUrl: 'synthetic' })).toThrow();
    expect(() =>
      discordBackfillPage({ ...page, items: [{ ...page.items[0], score: 10 }] }),
    ).toThrow();
    expect(() => discordBackfillPage(page, { entryId: other })).toThrow();
    expect(() => discordBackfillPage(page, { after: round })).toThrow();
    expect(() => discordBackfillPage({ ...page, nextAfter: other }, { limit: 1 })).toThrow();
    expect(() => discordBackfillPage({ ...page, revision: null })).toThrow();
    expect(() =>
      discordBackfillResult(
        { revision: other, items: [{ roundId: round, status: 'QUEUED' }] },
        request,
      ),
    ).toThrow();
    expect(() =>
      discordBackfillResult({ revision, items: [{ roundId: other, status: 'QUEUED' }] }, request),
    ).toThrow();
    expect(() =>
      discordBackfillResult(
        { revision, items: [{ roundId: round, status: 'QUEUED', messageId: 'synthetic' }] },
        request,
      ),
    ).toThrow();
  });
  it('returns only validated page and accepted outcomes; forwards stable safe errors only', async () => {
    const mock = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify(page), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ revision, items: [{ roundId: round, status: 'CONCEALED_ACCEPTED' }] }),
          { status: 202 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ code: 'integration.stale_revision', secret: 'synthetic' }), {
          status: 409,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ ...page, credential: 'synthetic' }), { status: 200 }),
      );
    vi.stubGlobal('fetch', mock);
    await expect(
      upstreamRequest(path + '?limit=50&entryId=' + entry, { method: 'GET' }),
    ).resolves.toEqual({ status: 200, data: page });
    expect(mock.mock.calls[0]![1]).toMatchObject({ cache: 'no-store', credentials: 'omit' });
    await expect(
      upstreamRequest(path, {
        method: 'POST',
        body: JSON.stringify(request),
        contentType: 'application/json',
      }),
    ).resolves.toEqual({
      status: 202,
      data: { revision, items: [{ roundId: round, status: 'CONCEALED_ACCEPTED' }] },
    });
    const rejected = await upstreamRequest(path, {
      method: 'POST',
      body: JSON.stringify(request),
    }).catch((e: unknown) => e);
    expect(rejected).toMatchObject({ status: 409, data: { code: 'integration.stale_revision' } });
    expect(JSON.stringify(rejected)).not.toContain('synthetic');
    await expect(upstreamRequest(path, { method: 'GET' })).rejects.toMatchObject({ status: 502 });
  });
  it('selects only safe modes and divides a large explicit selection into 50-item batches', () => {
    expect(eligibleDiscordBackfill('UNSENT', 'SEND_MISSING')).toBe(true);
    expect(eligibleDiscordBackfill('SYNCED', 'SEND_MISSING')).toBe(false);
    expect(eligibleDiscordBackfill('SYNCED', 'REFRESH_EXISTING')).toBe(true);
    expect(eligibleDiscordBackfill('CONCEALED', 'RETRY_FAILED')).toBe(false);
    expect(eligibleDiscordBackfill('UNCERTAIN', 'RETRY_FAILED')).toBe(false);
    expect(eligibleDiscordBackfill('EXHAUSTED', 'RETRY_FAILED')).toBe(true);
    expect(
      discordBackfillBatches(Array.from({ length: 121 }, (_, i) => id(i + 10))).map(
        (x) => x.length,
      ),
    ).toEqual([50, 50, 21]);
  });
});
