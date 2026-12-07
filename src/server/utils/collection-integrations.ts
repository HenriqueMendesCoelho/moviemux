import { createError } from 'nuxt/server';
import {
  discordBackfillId,
  discordBackfillPage,
  discordBackfillQuery,
  discordBackfillRequest,
  discordBackfillResult,
  type DiscordBackfillPreview,
} from '../../modules/ranking/utils/discordBackfillContract';
import { discordPresentation } from '../../modules/ranking/utils/discordPresentationContract';
import { discordDiagnostics } from '../../modules/ranking/utils/discordDiagnosticsContract';
import { collectionContractPath } from './collection-contract-path';
const uuid = '[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}';
const root = new RegExp(`^/rankings/${uuid}/integrations$`);
const discord = new RegExp(`^/rankings/${uuid}/integrations/discord$`);
export type IntegrationOperation =
  | 'list'
  | 'configure'
  | 'disconnect'
  | 'diagnostics'
  | 'backfill-preview'
  | 'backfill-submit'
  | 'presentation-read'
  | 'presentation-write';
export function collectionIntegrationOperation(
  path: string,
  method: string,
): IntegrationOperation | undefined {
  path = collectionContractPath(path);
  if (method === 'GET' && root.test(path)) return 'list';
  if (method === 'GET' && path.endsWith('/diagnostics') && discord.test(path.slice(0, -12)))
    return 'diagnostics';
  if (path.endsWith('/backfill') && discord.test(path.slice(0, -9))) {
    if (method === 'GET') return 'backfill-preview';
    if (method === 'POST') return 'backfill-submit';
  }
  if (path.endsWith('/presentation') && discord.test(path.slice(0, -13))) {
    if (method === 'GET') return 'presentation-read';
    if (method === 'PATCH') return 'presentation-write';
  }
  if (discord.test(path)) {
    if (method === 'PUT') return 'configure';
    if (method === 'DELETE') return 'disconnect';
  }
  return undefined;
}
export function invalidCollectionIntegration(): never {
  throw createError({
    status: 400,
    message: 'Invalid collection integration request',
    data: { code: 'integration.invalid_discord_webhook' },
  });
}
export function invalidDiscordPresentation(): never {
  throw createError({
    status: 400,
    message: 'Invalid Discord presentation request',
    data: { code: 'integration.invalid_discord_presentation' },
  });
}
export function invalidDiscordBackfill(): never {
  throw createError({
    status: 400,
    message: 'Invalid Discord history request',
    data: { code: 'integration.invalid_backfill' },
  });
}
export function collectionIntegrationQuery(
  operation: IntegrationOperation,
  query: URLSearchParams,
  hasQueryDelimiter = false,
): DiscordBackfillPreview | undefined {
  if (operation !== 'backfill-preview') {
    if (query.size || hasQueryDelimiter) {
      if (operation === 'backfill-submit') invalidDiscordBackfill();
      if (operation === 'presentation-read' || operation === 'presentation-write')
        invalidDiscordPresentation();
      invalidCollectionIntegration();
    }
    return undefined;
  }
  try {
    const valid = ['limit', 'after', 'entryId'];
    if (
      (hasQueryDelimiter && !query.size) ||
      [...query.keys()].some((key) => !valid.includes(key) || query.getAll(key).length !== 1)
    )
      return invalidDiscordBackfill();
    const limit = query.get('limit');
    if (limit !== null && !/^(?:[1-9]|[1-4][0-9]|50)$/.test(limit)) return invalidDiscordBackfill();
    const after = query.get('after'),
      entryId = query.get('entryId');
    return discordBackfillQuery({
      ...(limit === null ? {} : { limit: Number(limit) }),
      ...(after === null ? {} : { after: discordBackfillId(after) }),
      ...(entryId === null ? {} : { entryId: discordBackfillId(entryId) }),
    });
  } catch {
    return invalidDiscordBackfill();
  }
}
export function collectionIntegrationBody(
  operation: IntegrationOperation,
  body?: string,
  contentType?: string,
): string | undefined {
  if (operation === 'presentation-write') {
    try {
      if (contentType !== 'application/json' || !body || body.length > 1024)
        return invalidDiscordPresentation();
      return JSON.stringify(discordPresentation(JSON.parse(body)));
    } catch {
      return invalidDiscordPresentation();
    }
  }
  if (operation === 'presentation-read') {
    if (body) invalidDiscordPresentation();
    return undefined;
  }
  if (operation === 'backfill-submit') {
    try {
      if (contentType !== 'application/json' || !body || body.length > 4096)
        return invalidDiscordBackfill();
      return JSON.stringify(discordBackfillRequest(JSON.parse(body)));
    } catch {
      return invalidDiscordBackfill();
    }
  }
  if (operation !== 'configure') {
    if (body) {
      if (operation === 'backfill-preview') invalidDiscordBackfill();
      invalidCollectionIntegration();
    }
    return undefined;
  }
  if (contentType !== 'application/json' || !body || body.length > 512)
    invalidCollectionIntegration();
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return invalidCollectionIntegration();
  }
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    Object.keys(data).length !== 1 ||
    !('webhookUrl' in data) ||
    typeof data.webhookUrl !== 'string' ||
    !/^https:\/\/discord\.com\/api\/webhooks\/[0-9]{17,20}\/[A-Za-z0-9_-]{20,200}$/.test(
      data.webhookUrl,
    )
  )
    invalidCollectionIntegration();
  return JSON.stringify({ webhookUrl: data.webhookUrl });
}
export interface IntegrationStatus {
  provider: 'DISCORD';
  configured: boolean;
}
export function integrationStatus(value: unknown): IntegrationStatus {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== 2 ||
    !('provider' in value) ||
    value.provider !== 'DISCORD' ||
    !('configured' in value) ||
    typeof value.configured !== 'boolean'
  )
    throw createError({ status: 502, message: 'Invalid integration response' });
  return { provider: 'DISCORD', configured: value.configured };
}
export function collectionIntegrationResponse(
  operation: IntegrationOperation,
  status: number,
  text: string,
  requestBody?: string,
  requestQuery = new URLSearchParams(),
) {
  if (status !== (operation === 'backfill-submit' ? 202 : 200))
    throw createError({ status: 502, message: 'Invalid integration response' });
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw createError({ status: 502, message: 'Invalid integration response' });
  }
  if (operation === 'backfill-preview' || operation === 'backfill-submit') {
    try {
      return {
        status,
        data:
          operation === 'backfill-preview'
            ? discordBackfillPage(data, collectionIntegrationQuery(operation, requestQuery) ?? {})
            : discordBackfillResult(
                data,
                discordBackfillRequest(JSON.parse(requestBody ?? 'null')),
              ),
      };
    } catch {
      throw createError({ status: 502, message: 'Invalid Discord history response' });
    }
  }
  if (operation === 'presentation-read' || operation === 'presentation-write') {
    try {
      const result = discordPresentation(data);
      if (operation === 'presentation-write') {
        const expected = discordPresentation(JSON.parse(requestBody ?? 'null'));
        if (expected.role_id !== result.role_id || expected.bot_name !== result.bot_name)
          throw new Error('Unconfirmed presentation');
      }
      return { status, data: result };
    } catch {
      throw createError({ status: 502, message: 'Invalid Discord presentation response' });
    }
  }
  if (operation === 'diagnostics') {
    try {
      return { status, data: discordDiagnostics(data) };
    } catch {
      throw createError({ status: 502, message: 'Invalid integration diagnostics' });
    }
  }
  if (operation === 'list') {
    if (!Array.isArray(data) || data.length !== 1)
      throw createError({ status: 502, message: 'Invalid integration response' });
    return { status, data: [integrationStatus(data[0])] };
  }
  const result = integrationStatus(data);
  if (result.configured !== (operation === 'configure'))
    throw createError({ status: 502, message: 'Invalid integration response' });
  return { status, data: result };
}
export function collectionIntegrationError(
  operation: IntegrationOperation,
  status: number,
  text: string,
): string | undefined {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!data || typeof data !== 'object' || !('code' in data)) return undefined;
  if (operation === 'backfill-preview' || operation === 'backfill-submit') {
    const allowed =
      status === 404
        ? ['ranking.not_found']
        : status === 400
          ? ['integration.invalid_backfill']
          : status === 409
            ? [
                'ranking.archived_read_only',
                'integration.not_configured',
                'integration.stale_revision',
                'integration.dispatch_disabled',
              ]
            : status === 503
              ? ['integration.key_unavailable']
              : [];
    return typeof data.code === 'string' && allowed.includes(data.code) ? data.code : undefined;
  }
  if (operation === 'presentation-read' || operation === 'presentation-write') {
    const allowed =
      status === 404
        ? ['ranking.not_found']
        : status === 409
          ? ['ranking.archived_read_only', 'integration.not_configured']
          : status === 400 && operation === 'presentation-write'
            ? ['integration.invalid_discord_presentation']
            : [];
    return typeof data.code === 'string' && allowed.includes(data.code) ? data.code : undefined;
  }
  const expected =
    status === 404
      ? 'ranking.not_found'
      : operation !== 'list' && status === 409
        ? 'ranking.archived_read_only'
        : operation === 'configure' && status === 400
          ? 'integration.invalid_discord_webhook'
          : operation === 'configure' && status === 503
            ? 'integration.key_unavailable'
            : undefined;
  return data.code === expected ? expected : undefined;
}
