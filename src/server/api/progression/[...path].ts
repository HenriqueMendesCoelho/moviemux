import { createError, defineEventHandler, setResponseStatus } from 'nuxt/server';
import type { H3Event } from 'h3';
import { boundedBody } from '../../utils/body';
import { isActiveSession, readActiveSession } from '../../utils/session';
import { revokeSession } from '../../utils/session-registry';
import {
  invalidProgression,
  progressionBody,
  progressionOperation,
  progressionUpstream,
  progressionWithoutBody,
  PROGRESSION_LIMIT,
} from '../../utils/progression';

export default defineEventHandler(async (event) => {
  event.res.headers.set('cache-control', 'no-store, private');
  event.res.headers.set('pragma', 'no-cache');
  const path = event.url.pathname.slice(4);
  const method = event.req.method;
  const native = (event as typeof event & Partial<Pick<H3Event, 'node'>>).node;
  const original = native?.req.originalUrl ?? native?.req.url;
  const operation = progressionOperation(path, method);
  if (!operation || (original !== undefined && original.split('?')[0] !== '/api' + path))
    throw createError({ status: 404, message: 'API route not available' });
  const session = await readActiveSession(event);
  if (operation.startsWith('admin-') && !session.user.roles.includes('ADM'))
    throw createError({ status: 403, message: 'Access denied' });
  if (event.url.searchParams.size || original?.includes('?') || event.url.search)
    invalidProgression();
  const read = progressionWithoutBody(operation);
  if (event.req.headers.has('purpose') || event.req.headers.has('sec-purpose'))
    invalidProgression();
  if (
    read &&
    (event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') && event.req.headers.get('content-length') !== '0'))
  )
    invalidProgression();
  let raw = '';
  try {
    raw = await boundedBody(event, read ? 0 : PROGRESSION_LIMIT, true);
  } catch {
    invalidProgression();
  }
  const body = progressionBody(
    operation,
    raw,
    event.req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase(),
  );
  try {
    const result = await progressionUpstream(
      path,
      method,
      operation,
      session.secure.accessToken,
      body,
    );
    if (!isActiveSession(session)) throw createError({ status: 401, message: 'Session expired' });
    setResponseStatus(event, result.status);
    return result.data;
  } catch (error) {
    if (typeof error === 'object' && error && 'status' in error && error.status === 401)
      revokeSession(session.user.generation, session.user.expiresAt);
    throw error;
  }
});
