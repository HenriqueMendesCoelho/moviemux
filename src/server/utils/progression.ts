import { createError, useRuntimeConfig } from 'nuxt/server';
import { fixedUpstream } from './security';
import { readBadgeProjection } from '../../modules/progression/utils/badgeProjection';
import {
  isProgressionId,
  readLegacyState,
  readProgression,
} from '../../modules/progression/utils/progressionContract';

import {
  readActiveXpEvent,
  readXpEvent,
  readXpEvents,
  readXpSchedule,
} from '../../modules/progression/utils/xpEventContract';

export type ProgressionOperation =
  | 'read'
  | 'navigation'
  | 'acknowledge'
  | 'admin-read'
  | 'admin-write'
  | 'event-active'
  | 'admin-events'
  | 'admin-schedule'
  | 'admin-cancel';
export const PROGRESSION_LIMIT = 1024;
const EVENT_LIST_LIMIT = 96 * 1024;
export function progressionWithoutBody(operation: ProgressionOperation) {
  return ['read', 'admin-read', 'event-active', 'admin-events', 'admin-cancel'].includes(operation);
}

export function progressionOperation(
  path: string,
  method: string,
): ProgressionOperation | undefined {
  if (path === '/progression/me' && method === 'GET') return 'read';
  if (path === '/progression/me/navigation' && method === 'POST') return 'navigation';
  if (path === '/progression/me/badges/acknowledge' && method === 'POST') return 'acknowledge';
  if (path === '/progression/events/active' && method === 'GET') return 'event-active';
  if (path === '/progression/events' && method === 'GET') return 'admin-events';
  if (path === '/progression/events' && method === 'POST') return 'admin-schedule';
  const event = /^\/progression\/events\/([^/]+)$/.exec(path);
  if (event && method === 'DELETE' && isProgressionId(event[1])) return 'admin-cancel';
  const admin = /^\/progression\/admin\/accounts\/([^/]+)\/legacy-badge$/.exec(path);
  if (!admin || !isProgressionId(admin[1])) return;
  if (method === 'GET') return 'admin-read';
  if (method === 'PUT') return 'admin-write';
}

export function invalidProgression(): never {
  throw createError({ status: 400, message: 'Invalid progression request' });
}
function invalidResponse(): never {
  throw createError({ status: 502, message: 'Invalid progression response' });
}

// Strict flat JSON, including decoded-key duplicate detection. No arbitrary DTO
// data crosses this boundary, even if a future backend learns more fields.
const stringToken = String.raw`"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*"`;
const scalar = `${stringToken}|true|false|null|0|[1-9][0-9]*`;
const ws = String.raw`[ \t\r\n]*`;
const field = new RegExp(`${ws}(${stringToken})${ws}:${ws}(${scalar})${ws}`, 'y');
function fields(raw: string): Record<string, unknown> | undefined {
  if (Buffer.byteLength(raw) > PROGRESSION_LIMIT) return;
  const begin = /^[ \t\r\n]*\{/.exec(raw);
  if (!begin) return;
  let position = begin[0].length;
  const result: Record<string, unknown> = Object.create(null);
  while (Object.keys(result).length < 10) {
    field.lastIndex = position;
    const match = field.exec(raw);
    if (!match?.[1] || !match[2]) return;
    const key = JSON.parse(match[1]) as string;
    if (Object.hasOwn(result, key)) return;
    result[key] = JSON.parse(match[2]);
    position = field.lastIndex;
    if (raw[position] === '}' && /^[ \t\r\n]*$/.test(raw.slice(position + 1))) return result;
    if (raw[position++] !== ',') return;
  }
}

export function progressionBody(
  operation: ProgressionOperation,
  raw: string,
  contentType?: string,
): string | undefined {
  if (progressionWithoutBody(operation)) {
    if (raw) invalidProgression();
    return;
  }
  if (contentType !== 'application/json') invalidProgression();
  const value = fields(raw);
  if (!value) return invalidProgression();
  const count = Object.keys(value).length;
  if (operation === 'admin-schedule') {
    const schedule = readXpSchedule(value);
    return schedule ? JSON.stringify(schedule) : invalidProgression();
  }
  if (operation === 'admin-write') {
    if (count !== 1 || typeof value.granted !== 'boolean') return invalidProgression();
    return JSON.stringify({ granted: value.granted });
  }
  if (operation === 'acknowledge') {
    const badge = readBadgeProjection(value);
    if (!badge || (badge.highest_level_badge === null && !badge.legacy_badge))
      return invalidProgression();
    return JSON.stringify(badge);
  }
  const { action, collection_id, entry_id } = value;
  if (action === 'OPEN_COLLECTION' && count === 2 && isProgressionId(collection_id))
    return JSON.stringify({ action, collection_id });
  if (
    action === 'OPEN_MOVIE_ENTRY' &&
    count === 3 &&
    isProgressionId(collection_id) &&
    isProgressionId(entry_id)
  )
    return JSON.stringify({ action, collection_id, entry_id });
  if ((action === 'OPEN_DISCOVER' || action === 'OPEN_PROFILE') && count === 1)
    return JSON.stringify({ action });
  return invalidProgression();
}

export function progressionResponse(operation: ProgressionOperation, status: number, raw: string) {
  if (operation === 'admin-write') {
    if (status === 204 && raw === '') return null;
    return invalidResponse();
  }
  if (operation === 'admin-cancel') return status === 204 && raw === '' ? null : invalidResponse();
  if (operation === 'event-active' && status === 204 && raw === '') return null;
  if (
    operation === 'admin-events' ||
    operation === 'admin-schedule' ||
    operation === 'event-active'
  ) {
    if (status !== (operation === 'admin-schedule' ? 201 : 200)) return invalidResponse();
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return invalidResponse();
    }
    if (operation === 'admin-events') return readXpEvents(json) ?? invalidResponse();
    if (operation === 'admin-schedule') return readXpEvent(json) ?? invalidResponse();
    const active = readActiveXpEvent(json);
    if (active === undefined) return invalidResponse();
    return { event: active };
  }
  if (status !== 200) return invalidResponse();
  const value = fields(raw);
  if (operation === 'admin-read') return readLegacyState(value) ?? invalidResponse();
  const progression = readProgression(value);
  if (!progression) return invalidResponse();
  if (
    operation === 'acknowledge' &&
    (progression.acknowledged_level_badge === undefined ||
      progression.acknowledged_legacy_badge === undefined)
  )
    return invalidResponse();
  return progression;
}

export async function progressionUpstream(
  path: string,
  method: string,
  operation: ProgressionOperation,
  token: string,
  body?: string,
) {
  if (progressionOperation(path, method) !== operation) return invalidProgression();
  const base = fixedUpstream(String(useRuntimeConfig().apiUpstream || ''));
  const target = new URL(base.pathname.replace(/\/$/, '') + path, base.origin);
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
    throw createError({
      status: [400, 401, 403, 404, 409, 422, 429].includes(response.status) ? response.status : 502,
      message:
        response.status === 401
          ? 'Session expired'
          : response.status === 403
            ? 'Access denied'
            : 'Progression unavailable',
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
        if (size > (operation === 'admin-events' ? EVENT_LIST_LIMIT : PROGRESSION_LIMIT)) {
          await reader.cancel();
          invalidResponse();
        }
        chunks.push(value);
      }
      raw = new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
    }
  } catch {
    return invalidResponse();
  }
  return { status: response.status, data: progressionResponse(operation, response.status, raw) };
}
