import { createError, defineEventHandler, setResponseStatus, useRuntimeConfig } from 'nuxt/server';
import { isTvEnabled } from '../../core/tv-availability';
import type { H3Event } from 'h3';
import { boundedBody } from './body';
import { isActiveSession, readActiveSession } from './session';
import { revokeSession } from './session-registry';
import {
  invalidRecommendation,
  recommendationBody,
  recommendationBodyless,
  recommendationOperation,
  recommendationQuery,
  recommendationUpstream,
  RECOMMENDATION_BODY_LIMIT,
} from './recommendations';

export default defineEventHandler(async (event) => {
  event.res.headers.set('cache-control', 'no-store, private');
  event.res.headers.set('pragma', 'no-cache');
  const path = event.url.pathname.slice(4);
  const method = event.req.method;
  const native = (event as typeof event & Partial<Pick<H3Event, 'node'>>).node;
  const original = native?.req.originalUrl ?? native?.req.url;
  const operation = recommendationOperation(path, method);
  if (!operation || (original !== undefined && original.split('?')[0] !== '/api' + path))
    throw createError({ status: 404, message: 'API route not available' });
  const session = await readActiveSession(event);
  if (event.req.headers.has('purpose') || event.req.headers.has('sec-purpose'))
    return invalidRecommendation();
  const query =
    original !== undefined
      ? original.includes('?')
        ? original.slice(original.indexOf('?') + 1)
        : undefined
      : event.url.search
        ? event.url.search.slice(1)
        : undefined;
  const page = recommendationQuery(operation, query);
  const bodyless = recommendationBodyless(operation);
  if (
    bodyless &&
    (event.req.headers.has('transfer-encoding') ||
      (event.req.headers.has('content-length') && event.req.headers.get('content-length') !== '0'))
  )
    return invalidRecommendation();
  let raw: string;
  try {
    raw = await boundedBody(event, bodyless ? 0 : RECOMMENDATION_BODY_LIMIT, true);
  } catch {
    return invalidRecommendation();
  }
  const body = recommendationBody(
    operation,
    raw,
    event.req.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase(),
  );
  if (
    operation.kind === 'send' &&
    body &&
    !isTvEnabled(useRuntimeConfig().public.tvEnabled) &&
    JSON.parse(body).media_type === 'TV'
  )
    throw createError({
      status: 503,
      message: 'TV unavailable',
      data: { code: 'recommendation.tv_disabled' },
    });
  try {
    const result = await recommendationUpstream(
      path,
      method,
      operation,
      page,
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
