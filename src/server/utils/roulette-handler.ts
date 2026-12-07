import { createError, defineEventHandler, setResponseStatus, useRuntimeConfig } from 'nuxt/server';
import type { H3Event } from 'h3';
import { boundedBody } from './body';
import { isActiveSession, readActiveSession } from './session';
import { fixedUpstream } from './security';
import { revokeSession } from './session-registry';
import {
  isId,
  rouletteOperation,
  rouletteRequest,
  rouletteResponse,
} from '../../modules/roulette/contract';
const invalid = () => {
  throw createError({ status: 400, message: 'Invalid roulette request' });
};
const invalidResponse = () => {
  throw createError({ status: 502, message: 'Invalid roulette response' });
};
async function responseBody(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  let total = 0;
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
      total += value.length;
      if (total > 128 * 1024) {
        await reader.cancel();
        return invalidResponse();
      }
      chunks.push(value);
    }
  } catch {
    return invalidResponse();
  }
}
export default defineEventHandler(async (event) => {
  event.res.headers.set('cache-control', 'no-store, private');
  const path = event.url.pathname.slice(4),
    method = event.req.method;
  const route = rouletteOperation(path, method);
  const native = (event as typeof event & Partial<Pick<H3Event, 'node'>>).node;
  const original = native?.req.originalUrl ?? native?.req.url;
  if (!route || (original !== undefined && original.split('?')[0] !== '/api' + path))
    throw createError({ status: 404, message: 'API route not available' });
  const session = await readActiveSession(event);
  if (event.req.headers.has('purpose') || event.req.headers.has('sec-purpose')) return invalid();
  const raw =
    original !== undefined
      ? original.includes('?')
        ? original.slice(original.indexOf('?') + 1)
        : undefined
      : event.url.search
        ? event.url.search.slice(1)
        : undefined;
  let after: string | undefined;
  if (raw !== undefined) {
    if (route.operation !== 'candidates' || !raw.startsWith('after=') || !isId(raw.slice(6)))
      return invalid();
    after = raw.slice(6);
  }
  let body: string | undefined;
  if (['create', 'consent', 'spin'].includes(route.operation)) {
    if (
      event.req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() !==
      'application/json'
    )
      return invalid();
    try {
      const data = rouletteRequest(
        route.operation,
        JSON.parse(await boundedBody(event, 8192, true)),
      );
      if (!data) return invalid();
      body = JSON.stringify(data);
    } catch {
      return invalid();
    }
  } else {
    if (
      event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') && event.req.headers.get('content-length') !== '0')
    )
      return invalid();
    try {
      if (await boundedBody(event, 0, true)) return invalid();
    } catch {
      return invalid();
    }
  }
  const base = fixedUpstream(String(useRuntimeConfig().apiUpstream || ''));
  const target = new URL(base.pathname.replace(/\/$/, '') + path, base.origin);
  if (after) target.searchParams.set('after', after);
  let response: Response;
  try {
    response = await fetch(target, {
      method,
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
      headers: {
        accept: 'application/json',
        authorization: `Bearer ${session.secure.accessToken}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body,
    });
  } catch {
    throw createError({ status: 502, message: 'API unavailable' });
  }
  if (!isActiveSession(session)) throw createError({ status: 401, message: 'Session expired' });
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    if (response.status === 401) revokeSession(session.user.generation, session.user.expiresAt);
    throw createError({
      status: [400, 401, 403, 404, 409, 429].includes(response.status) ? response.status : 502,
      message: 'Roulette operation unavailable',
    });
  }
  const rawBody = await responseBody(response);
  if (!isActiveSession(session)) throw createError({ status: 401, message: 'Session expired' });
  if (route.operation === 'leave' || route.operation === 'close') {
    if (response.status !== 204 || rawBody !== '') return invalidResponse();
    setResponseStatus(event, 204);
    return null;
  }
  if (response.status !== 200) return invalidResponse();
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    return invalidResponse();
  }
  const valid = rouletteResponse(route.operation, parsed, route.event, after);
  if (!valid) return invalidResponse();
  return valid;
});
