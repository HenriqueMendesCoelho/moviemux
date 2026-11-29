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

const id = 'b0000000-0000-4000-8000-000000000004';
const path = `/movies/collections/${id}/integrations`;
const webhook = `https://discord.com/api/webhooks/123456789012345678/synthetic_token_not_a_real_secret`;
afterEach(() => vi.unstubAllGlobals());

describe('collection integration boundary', () => {
  it('allows only exact scoped methods', () => {
    expect(allowedApiPath(path, 'GET')).toBe(true);
    expect(allowedApiPath(path + '/discord', 'PUT')).toBe(true);
    expect(allowedApiPath(path + '/discord', 'DELETE')).toBe(true);
    expect(allowedApiPath(path + '/discord', 'GET')).toBe(false);
    expect(allowedApiPath(path.replace(id, 'invalid'), 'GET')).toBe(false);
    expect(allowedApiPath('/public' + path, 'GET')).toBe(false);
    expect(() => assertRankingReadQuery(path, 'GET', new URLSearchParams('extra=1'))).toThrow();
  });

  it('only forwards a canonical credential and never accepts an actor or destination override', () => {
    const body = JSON.stringify({ webhookUrl: webhook });
    expect(rankingRequestBody(path + '/discord', 'PUT', body, 'application/json')).toBe(body);
    expect(() =>
      rankingRequestBody(
        path + '/discord',
        'PUT',
        JSON.stringify({ webhookUrl: webhook, owner: id }),
        'application/json',
      ),
    ).toThrow();
    expect(() =>
      rankingRequestBody(
        path + '/discord',
        'PUT',
        JSON.stringify({ webhookUrl: 'https://example.invalid' }),
        'application/json',
      ),
    ).toThrow();
    expect(() =>
      rankingRequestBody(path + '/discord', 'DELETE', body, 'application/json'),
    ).toThrow();
  });

  it('does not expose secret-bearing upstream responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(
            JSON.stringify([{ provider: 'DISCORD', configured: true, webhookUrl: webhook }]),
            { status: 200 },
          ),
        ),
    );
    const error = await upstreamRequest(path, { method: 'GET' }).catch((caught: unknown) => caught);
    expect(error).toMatchObject({ status: 502 });
    expect(JSON.stringify(error)).not.toContain('synthetic_token');
  });

  it('maps only the redacted status and known operational error', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(
          new Response(JSON.stringify([{ provider: 'DISCORD', configured: true }]), {
            status: 200,
          }),
        )
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ code: 'integration.key_unavailable', secret: webhook }), {
            status: 503,
          }),
        ),
    );
    await expect(upstreamRequest(path, { method: 'GET' })).resolves.toEqual({
      status: 200,
      data: [{ provider: 'DISCORD', configured: true }],
    });
    const result = await upstreamRequest(path + '/discord', { method: 'PUT' }).catch(
      (caught: unknown) => caught,
    );
    expect(result).toMatchObject({ status: 503, data: { code: 'integration.key_unavailable' } });
    expect(JSON.stringify(result)).not.toContain('synthetic_token');
  });
});
