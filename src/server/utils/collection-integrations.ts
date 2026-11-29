import { createError } from 'nuxt/server';
import { discordDiagnostics } from '../../modules/ranking/utils/discordDiagnosticsContract';
import { collectionContractPath } from './collection-contract-path';
const uuid = '[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}';
const root = new RegExp(`^/rankings/${uuid}/integrations$`);
const discord = new RegExp(`^/rankings/${uuid}/integrations/discord$`);
export type IntegrationOperation = 'list' | 'configure' | 'disconnect' | 'diagnostics';
export function collectionIntegrationOperation(
  path: string,
  method: string,
): IntegrationOperation | undefined {
  path = collectionContractPath(path);
  if (method === 'GET' && root.test(path)) return 'list';
  if (method === 'GET' && path.endsWith('/diagnostics') && discord.test(path.slice(0, -12)))
    return 'diagnostics';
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
export function collectionIntegrationBody(
  operation: IntegrationOperation,
  body?: string,
  contentType?: string,
): string | undefined {
  if (operation !== 'configure') {
    if (body) invalidCollectionIntegration();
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
) {
  if (status !== 200) throw createError({ status: 502, message: 'Invalid integration response' });
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw createError({ status: 502, message: 'Invalid integration response' });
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
