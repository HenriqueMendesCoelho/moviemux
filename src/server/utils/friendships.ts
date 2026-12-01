import { createError, useRuntimeConfig } from 'nuxt/server';
import { fixedUpstream } from './security';
import {
  FRIENDSHIP_DEFAULT_LIMIT,
  FRIENDSHIP_MAX_LIMIT,
  isFriendshipId,
  isFriendshipLimit,
  isFriendshipView,
  isFriendshipAction,
  readFriendshipCandidates,
  readFriendshipPage,
  readFriendshipReceipt,
  readFriendshipRequest,
  readFriendshipUsernameRequest,
  readFriendshipUsernameState,
  readFriendshipUsernameResult,
  type FriendshipAction,
  type FriendshipView,
} from '../../modules/friendships/contract';

export const FRIENDSHIP_BODY_LIMIT = 1024;
const RESPONSE_LIMIT = 128 * 1024;
export type FriendshipOperation =
  | {
      kind:
        | 'candidates'
        | 'list'
        | 'request'
        | 'username-read'
        | 'username-write'
        | 'lookup'
        | 'request-username';
    }
  | { kind: FriendshipAction; id: string };
export function friendshipOperation(path: string, method: string): FriendshipOperation | undefined {
  if (method === 'GET' && path === '/friendships/candidates') return { kind: 'candidates' };
  if (method === 'GET' && path === '/friendships') return { kind: 'list' };
  if (method === 'POST' && path === '/friendships/requests') return { kind: 'request' };
  if (path === '/friendships/username/me') {
    if (method === 'GET') return { kind: 'username-read' };
    if (method === 'PUT') return { kind: 'username-write' };
  }
  if (method === 'POST' && path === '/friendships/lookup') return { kind: 'lookup' };
  if (method === 'POST' && path === '/friendships/requests/by-username')
    return { kind: 'request-username' };
  const match = /^\/friendships\/([^/]+)\/([^/]+)$/.exec(path);
  if (method === 'POST' && match && isFriendshipId(match[1]) && isFriendshipAction(match[2]))
    return { kind: match[2], id: match[1] };
}
export function invalidFriendship(): never {
  throw createError({
    status: 400,
    message: 'Invalid friendship request',
    data: { code: 'friendship.invalid_request' },
  });
}
function invalidResponse(): never {
  throw createError({ status: 502, message: 'Unconfirmed friendship response' });
}
interface Paging {
  query: string;
  limit: number;
  after?: string;
  view?: FriendshipView;
}
export function friendshipQuery(operation: FriendshipOperation, raw?: string): Paging {
  const paged = operation.kind === 'list' || operation.kind === 'candidates';
  const result: Paging = { query: '', limit: FRIENDSHIP_DEFAULT_LIMIT };
  if (raw !== undefined) {
    if (!paged || !raw || raw.length > 128) return invalidFriendship();
    const query = new URLSearchParams();
    for (const pair of raw.split('&')) {
      const pieces = pair.split('=');
      const [key, value] = pieces;
      if (pieces.length !== 2 || !key || value === undefined || query.has(key))
        return invalidFriendship();
      if (key === 'view' && operation.kind === 'list' && isFriendshipView(value))
        result.view = value;
      else if (key === 'limit' && /^[1-9][0-9]?$/.test(value) && isFriendshipLimit(Number(value)))
        result.limit = Number(value);
      else if (key === 'after' && isFriendshipId(value)) result.after = value;
      else return invalidFriendship();
      query.set(key, value);
    }
    result.query = query.toString();
  }
  if (operation.kind === 'list' && !result.view) return invalidFriendship();
  return result;
}

// Exact bounded wire grammar; reject duplicate decoded members, nested extras,
// trailing tokens and coerced numbers before validating the private projection.
const jsonString = new RegExp(
  String.raw`"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"`,
  'y',
);
const space = /[ \t\r\n]*/y;
const scalar = /(?:true|false|null|0|[1-9][0-9]*)/y;
function parseFriendshipJson(raw: string): unknown {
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
    if (depth > 4) return;
    if (raw[pos] === '{') {
      pos++;
      const fields: Record<string, unknown> = Object.create(null);
      skip();
      if (raw[pos] === '}') {
        pos++;
        return fields;
      }
      while (Object.keys(fields).length < 5 && pos < raw.length) {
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
      while (items.length < FRIENDSHIP_MAX_LIMIT && pos < raw.length) {
        const item = value(depth + 1);
        if (item === undefined) return;
        items.push(item);
        skip();
        const separator = raw[pos++];
        if (separator === ']') return items;
        if (separator !== ',') return;
      }
    } else if (raw[pos] === '"') return string();
    else {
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
export const friendshipBodyless = (operation: FriendshipOperation) =>
  !['request', 'username-write', 'lookup', 'request-username'].includes(operation.kind);
export function friendshipBody(
  operation: FriendshipOperation,
  raw: string,
  contentType?: string,
): string | undefined {
  if (friendshipBodyless(operation)) {
    if (raw) return invalidFriendship();
    return;
  }
  if (contentType !== 'application/json' || !raw || Buffer.byteLength(raw) > FRIENDSHIP_BODY_LIMIT)
    return invalidFriendship();
  const value = parseFriendshipJson(raw);
  const body =
    operation.kind === 'request'
      ? readFriendshipRequest(value)
      : readFriendshipUsernameRequest(value);
  if (!body) return invalidFriendship();
  return JSON.stringify(body);
}
export function friendshipResponse(
  operation: FriendshipOperation,
  status: number,
  raw: string,
  page: Paging,
  body?: string,
): unknown {
  if (Buffer.byteLength(raw) > RESPONSE_LIMIT) return invalidResponse();
  if (operation.kind === 'request' || operation.kind === 'request-username') {
    if (status !== 200 && status !== 201) return invalidResponse();
    return readFriendshipReceipt(parseFriendshipJson(raw)) ?? invalidResponse();
  }
  if (
    operation.kind === 'username-read' ||
    operation.kind === 'username-write' ||
    operation.kind === 'lookup'
  ) {
    if (status !== 200) return invalidResponse();
    const rawValue = parseFriendshipJson(raw);
    if (operation.kind === 'username-read')
      return readFriendshipUsernameState(rawValue) ?? invalidResponse();
    const submitted = readFriendshipUsernameRequest(parseFriendshipJson(body ?? ''));
    const value =
      operation.kind === 'lookup'
        ? readFriendshipUsernameResult(rawValue)
        : readFriendshipUsernameState(rawValue);
    if (!submitted || !value || value.username !== submitted.username) return invalidResponse();
    return value;
  }
  if (operation.kind === 'list' || operation.kind === 'candidates') {
    if (status !== 200) return invalidResponse();
    const value = parseFriendshipJson(raw);
    return (
      (operation.kind === 'list'
        ? readFriendshipPage(value, page.limit, page.after)
        : readFriendshipCandidates(value, page.limit, page.after)) ?? invalidResponse()
    );
  }
  if (status === 204 && raw === '') return null;
  return invalidResponse();
}

async function readBounded(response: Response, limit: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) {
      await reader.cancel();
      throw new Error('Private response too large');
    }
    chunks.push(value);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
}

function verifiedErrorCode(
  operation: FriendshipOperation,
  status: number,
  raw: string,
): string | undefined {
  const value = parseFriendshipJson(raw);
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).length !== 1 ||
    !Object.hasOwn(value, 'code')
  )
    return;
  const code = (value as { code?: unknown }).code;
  if (typeof code !== 'string') return;
  if (status === 400 && code === 'friendship.invalid_request') return code;
  if (status === 404 && code === 'friendship.not_found') return code;
  if (
    operation.kind === 'username-write' &&
    status === 409 &&
    ['friendship.username_unavailable', 'friendship.username_cooldown'].includes(code)
  )
    return code;
  if (operation.kind === 'lookup' && status === 429 && code === 'friendship.lookup_limit')
    return code;
  if (
    (operation.kind === 'request' || operation.kind === 'request-username' || 'id' in operation) &&
    status === 409 &&
    [
      'friendship.incoming_pending',
      'friendship.cooldown',
      'friendship.invalid_transition',
    ].includes(code)
  )
    return code;
  if (
    (operation.kind === 'request' || operation.kind === 'request-username') &&
    status === 429 &&
    ['friendship.rate_limit', 'friendship.pending_limit'].includes(code)
  )
    return code;
}

export async function friendshipUpstream(
  path: string,
  method: string,
  operation: FriendshipOperation,
  page: Paging,
  token: string,
  body?: string,
) {
  const verified = friendshipOperation(path, method);
  if (
    !verified ||
    verified.kind !== operation.kind ||
    ('id' in verified && (!('id' in operation) || verified.id !== operation.id))
  )
    return invalidFriendship();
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
    let code: string | undefined;
    if ([400, 404, 409, 429].includes(response.status)) {
      try {
        code = verifiedErrorCode(operation, response.status, await readBounded(response, 1024));
      } catch {
        /* generic sanitized error */
      }
    } else await response.body?.cancel().catch(() => {});
    const status = [400, 401, 403, 404, 409, 429].includes(response.status) ? response.status : 502;
    throw createError({
      status,
      message:
        status === 401
          ? 'Session expired'
          : status === 403
            ? 'Access denied'
            : 'Friendship unavailable',
      ...(code ? { data: { code } } : {}),
    });
  }
  let raw: string;
  try {
    raw = await readBounded(response, RESPONSE_LIMIT);
  } catch {
    return invalidResponse();
  }
  return {
    status: response.status,
    data: friendshipResponse(operation, response.status, raw, page, body),
  };
}
