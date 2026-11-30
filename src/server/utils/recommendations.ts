import { createError, useRuntimeConfig } from 'nuxt/server';
import { fixedUpstream } from './security';
import {
  isRecommendationDirection,
  isRecommendationId,
  isRecommendationLimit,
  readRecommendationDraft,
  readRecommendationItem,
  readRecommendationPage,
  readRecommendationRecipients,
  readRecommendationResponseDraft,
  readRecommendationUnreadCount,
  RECOMMENDATION_DEFAULT_LIMIT,
  RECOMMENDATION_MAX_LIMIT,
  type RecommendationDirection,
} from '../../modules/recommendations/contract';

export const RECOMMENDATION_BODY_LIMIT = 16 * 1024;
const RESPONSE_LIMIT = 512 * 1024;
export type RecommendationOperation =
  { kind: 'list' | 'recipients' | 'count' | 'send' } | { kind: 'read' | 'respond'; id: string };

export function recommendationOperation(
  path: string,
  method: string,
): RecommendationOperation | undefined {
  if (path === '/recommendations' && method === 'GET') return { kind: 'list' };
  if (path === '/recommendations' && method === 'POST') return { kind: 'send' };
  if (path === '/recommendations/recipients' && method === 'GET') return { kind: 'recipients' };
  if (path === '/recommendations/unread-count' && method === 'GET') return { kind: 'count' };
  const match = /^\/recommendations\/([^/]+)\/(read|respond)$/.exec(path);
  if (
    method === 'POST' &&
    match &&
    isRecommendationId(match[1]) &&
    (match[2] === 'read' || match[2] === 'respond')
  )
    return { kind: match[2], id: match[1] };
}
export function invalidRecommendation(): never {
  throw createError({
    status: 400,
    message: 'Invalid recommendation request',
    data: { code: 'recommendation.invalid_request' },
  });
}
function invalidResponse(): never {
  throw createError({ status: 502, message: 'Unconfirmed recommendation response' });
}
interface Paging {
  query: string;
  limit: number;
  after?: string;
  direction?: RecommendationDirection;
}
export function recommendationQuery(operation: RecommendationOperation, raw?: string): Paging {
  const paged = operation.kind === 'list' || operation.kind === 'recipients';
  const result: Paging = { query: '', limit: RECOMMENDATION_DEFAULT_LIMIT };
  if (raw !== undefined) {
    if (!paged || !raw || raw.length > 128) return invalidRecommendation();
    const query = new URLSearchParams();
    for (const pair of raw.split('&')) {
      const pieces = pair.split('=');
      const [key, value] = pieces;
      if (pieces.length !== 2 || !key || value === undefined || query.has(key))
        return invalidRecommendation();
      if (key === 'direction' && operation.kind === 'list' && isRecommendationDirection(value))
        result.direction = value;
      else if (
        key === 'limit' &&
        /^[1-9][0-9]?$/.test(value) &&
        isRecommendationLimit(Number(value))
      )
        result.limit = Number(value);
      else if (key === 'after' && isRecommendationId(value)) result.after = value;
      else return invalidRecommendation();
      query.set(key, value);
    }
    result.query = query.toString();
  }
  if (operation.kind === 'list' && !result.direction) return invalidRecommendation();
  return result;
}

// The exact wire grammar disallows floats, negative integers, duplicate decoded
// keys, excessive nesting or arrays, and trailing data before DTO validation.
// This private transport never forwards arbitrary upstream JSON.
const jsonString = new RegExp(
  String.raw`"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"`,
  'y',
);
const space = /[ \t\r\n]*/y;
const scalar = /(?:true|false|null|0|[1-9][0-9]*)/y;
function parseRecommendationJson(raw: string): unknown {
  let pos = 0;
  const skip = () => {
    space.lastIndex = pos;
    space.exec(raw);
    pos = space.lastIndex;
  };
  const string = () => {
    jsonString.lastIndex = pos;
    const token = jsonString.exec(raw)?.[0];
    if (!token) return undefined;
    pos = jsonString.lastIndex;
    return JSON.parse(token) as string;
  };
  function value(depth: number): unknown {
    skip();
    if (depth > 5) return;
    if (raw[pos] === '{') {
      pos++;
      const fields: Record<string, unknown> = Object.create(null);
      skip();
      if (raw[pos] === '}') {
        pos++;
        return fields;
      }
      while (Object.keys(fields).length < 12 && pos < raw.length) {
        skip();
        const key = string();
        skip();
        if (key === undefined || Object.hasOwn(fields, key) || raw[pos++] !== ':') return;
        const field = value(depth + 1);
        if (field === undefined) return;
        fields[key] = field;
        skip();
        const separator = raw[pos++];
        if (separator === '}') return fields;
        if (separator !== ',') return;
      }
    } else if (raw[pos] === '[') {
      pos++;
      const items: unknown[] = [];
      skip();
      if (raw[pos] === ']') {
        pos++;
        return items;
      }
      while (items.length < RECOMMENDATION_MAX_LIMIT && pos < raw.length) {
        const item = value(depth + 1);
        if (item === undefined) return;
        items.push(item);
        skip();
        const separator = raw[pos++];
        if (separator === ']') return items;
        if (separator !== ',') return;
      }
    } else if (raw[pos] === '"') {
      return string();
    } else {
      scalar.lastIndex = pos;
      const token = scalar.exec(raw)?.[0];
      if (token !== undefined) {
        pos = scalar.lastIndex;
        return JSON.parse(token);
      }
    }
  }
  const result = value(0);
  skip();
  if (pos === raw.length) return result;
}
export const recommendationBodyless = (operation: RecommendationOperation) =>
  operation.kind !== 'send' && operation.kind !== 'respond';
export function recommendationBody(
  operation: RecommendationOperation,
  raw: string,
  contentType?: string,
): string | undefined {
  if (recommendationBodyless(operation)) {
    if (raw) return invalidRecommendation();
    return;
  }
  if (
    contentType !== 'application/json' ||
    !raw ||
    Buffer.byteLength(raw) > RECOMMENDATION_BODY_LIMIT
  )
    return invalidRecommendation();
  const value = parseRecommendationJson(raw);
  const body =
    operation.kind === 'send'
      ? readRecommendationDraft(value)
      : readRecommendationResponseDraft(value);
  if (!body) return invalidRecommendation();
  return JSON.stringify(body);
}

export function recommendationResponse(
  operation: RecommendationOperation,
  status: number,
  raw: string,
  page: Paging,
  body?: string,
): unknown {
  if (operation.kind === 'read') {
    if (status === 204 && raw === '') return null;
    return invalidResponse();
  }
  if (status !== (operation.kind === 'send' ? 201 : 200) || Buffer.byteLength(raw) > RESPONSE_LIMIT)
    return invalidResponse();
  const value = parseRecommendationJson(raw);
  if (operation.kind === 'list')
    return page.direction
      ? (readRecommendationPage(value, page.direction, page.limit, page.after) ?? invalidResponse())
      : invalidResponse();
  if (operation.kind === 'recipients')
    return readRecommendationRecipients(value, page.limit, page.after) ?? invalidResponse();
  if (operation.kind === 'count') return readRecommendationUnreadCount(value) ?? invalidResponse();
  const item = readRecommendationItem(value);
  if (!item) return invalidResponse();
  if (operation.kind === 'send') {
    const draft = readRecommendationDraft(parseRecommendationJson(body ?? ''));
    if (
      !draft ||
      item.direction !== 'OUTGOING' ||
      item.media_type !== draft.media_type ||
      item.tmdb_id !== draft.tmdb_id ||
      item.title !== draft.title ||
      item.poster_path !== draft.poster_path ||
      item.message !== draft.message ||
      item.unread ||
      item.response !== null ||
      item.responded_at !== null
    )
      return invalidResponse();
  } else if (operation.kind === 'respond') {
    const submitted = readRecommendationResponseDraft(parseRecommendationJson(body ?? ''));
    if (
      !submitted ||
      item.recommendation_id !== operation.id ||
      item.direction !== 'INCOMING' ||
      item.unread ||
      item.response !== submitted.response ||
      item.responded_at === null
    )
      return invalidResponse();
  }
  return item;
}

const errorCodes: Record<number, string> = {
  400: 'recommendation.invalid_request',
  404: 'recommendation.not_found',
  409: 'recommendation.already_responded',
  429: 'recommendation.rate_limit',
};
export async function recommendationUpstream(
  path: string,
  method: string,
  operation: RecommendationOperation,
  page: Paging,
  token: string,
  body?: string,
) {
  const verified = recommendationOperation(path, method);
  if (
    !verified ||
    verified.kind !== operation.kind ||
    ('id' in verified && (!('id' in operation) || verified.id !== operation.id))
  )
    return invalidRecommendation();
  const base = fixedUpstream(String(useRuntimeConfig().apiUpstream || ''));
  const target = new URL(base.pathname.replace(/\/$/, '') + path, base.origin);
  target.search = page.query;
  let response: Response;
  try {
    response = await fetch(target, {
      method,
      body,
      redirect: 'manual',
      cache: 'no-store',
      signal: AbortSignal.timeout(15000),
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${token}`,
        ...(body ? { 'content-type': 'application/json' } : {}),
      },
    });
  } catch {
    throw createError({ status: 502, message: 'API unavailable' });
  }
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    const status = [400, 401, 403, 404, 409, 429].includes(response.status) ? response.status : 502;
    throw createError({
      status,
      message:
        status === 401
          ? 'Session expired'
          : status === 403
            ? 'Access denied'
            : 'Recommendation unavailable',
      ...(errorCodes[status] ? { data: { code: errorCodes[status] } } : {}),
    });
  }
  let raw = '';
  try {
    const reader = response.body?.getReader();
    if (reader) {
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > RESPONSE_LIMIT) {
          await reader.cancel();
          return invalidResponse();
        }
        chunks.push(value);
      }
      raw = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    }
  } catch {
    return invalidResponse();
  }
  return {
    status: response.status,
    data: recommendationResponse(operation, response.status, raw, page, body),
  };
}
