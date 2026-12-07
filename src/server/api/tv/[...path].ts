import { defineEventHandler, createError, setResponseStatus, useRuntimeConfig } from 'nuxt/server';
import { isTvEnabled } from '../../../core/tv-availability';
import type { H3Event } from 'h3';
import { readActiveSession } from '../../utils/session';
import { boundedBody } from '../../utils/body';
import { upstreamRequest } from '../../utils/upstream';
import { tvOperation, tvQuery, tvBody, tvResponse } from '../../utils/tv-contract';

export default defineEventHandler(async (event) => {
  if (!isTvEnabled(useRuntimeConfig().public.tvEnabled))
    throw createError({ status: 404, message: 'API route not available' });
  const path = event.url.pathname.slice(4);
  const operation = tvOperation(path, event.req.method);
  if (!operation) throw createError({ status: 404, message: 'API route not available' });
  const native = (event as typeof event & Partial<Pick<H3Event, 'node'>>).node;
  const raw = native?.req.originalUrl ?? native?.req.url;
  if (raw !== undefined && raw.split('?', 1)[0] !== event.url.pathname)
    throw createError({ status: 400, message: 'Invalid TV request' });
  const session = await readActiveSession(event);
  let query: string, body: string | undefined;
  try {
    if (event.url.search.length > 1025) throw new Error('Query too large');
    query = tvQuery(operation.op, event.url.searchParams);
    const rating = ['rate', 'seriesRate', 'seasonRate'].includes(operation.op);
    const rawBody = await boundedBody(event, rating ? 4096 : 2048, true);
    body = tvBody(operation.op, rawBody);
    if (
      body !== undefined &&
      event.req.headers.get('content-type')?.toLowerCase().split(';', 1)[0]?.trim() !==
        'application/json'
    )
      throw new Error('Invalid content type');
  } catch {
    throw createError({ status: 400, message: 'Invalid TV request' });
  }
  const result = await upstreamRequest(path + (query ? '?' + query : ''), {
    method: event.req.method,
    token: session.secure.accessToken,
    ...(body === undefined ? {} : { body, contentType: 'application/json' }),
  });
  try {
    const data = tvResponse(operation, result.status, result.data);
    setResponseStatus(event, result.status);
    return data;
  } catch {
    throw createError({ status: 502, message: 'Invalid TV response' });
  }
});
