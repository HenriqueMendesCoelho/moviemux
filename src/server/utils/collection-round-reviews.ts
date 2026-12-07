import { createError } from 'nuxt/server';
import {
  reviewPage,
  participationPage,
  ownStatus,
  reviewOrders,
} from '../../modules/ranking/utils/collectionRoundReviewsContract';
const uuid = '[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}';
const pattern = new RegExp(`^/rankings/${uuid}/entries/${uuid}/rounds/(${uuid})/reviews$`);
export function ownReviewOperation(path: string, method: string) {
  if (method !== 'GET' || !path.endsWith('/reviews/me')) return undefined;
  return pattern.exec(path.slice(0, -3))?.[1];
}
export function ownReviewResponse(round: string, status: number, data: unknown) {
  try {
    if (status !== 200) throw new Error();
    return { status: 200, data: ownStatus(data, round.toLowerCase()) };
  } catch {
    throw createError({ status: 502, message: 'Invalid own-rating response' });
  }
}
export function reviewOperation(path: string, method: string) {
  return method === 'GET' ? pattern.exec(path)?.[1] : undefined;
}
export function reviewQuery(query: URLSearchParams) {
  const keys = new Set<string>();
  for (const [k, v] of query) {
    const valid =
      k === 'page'
        ? /^[1-9]\d{0,4}$/.test(v) && Number(v) <= 10000
        : k === 'size'
          ? /^(?:[1-9][0-9]?|100)$/.test(v)
          : k === 'sort'
            ? (reviewOrders as readonly string[]).includes(v)
            : false;
    if (keys.has(k) || !valid)
      throw createError({
        status: 400,
        message: 'Invalid review query',
        data: { code: 'ranking.invalid_page' },
      });
    keys.add(k);
  }
}
export function reviewResponse(round: string, status: number, data: unknown) {
  try {
    if (status !== 200) throw new Error();
    return { status: 200, data: reviewPage(data, round.toLowerCase()) };
  } catch {
    throw createError({ status: 502, message: 'Invalid review response' });
  }
}

export function participationOperation(path: string, method: string) {
  if (method !== 'GET' || !path.endsWith('/reviews/participants')) return undefined;
  return pattern.exec(path.slice(0, -'/participants'.length))?.[1];
}
export function participationQuery(query: URLSearchParams) {
  const keys = new Set<string>();
  for (const [k, v] of query) {
    const valid =
      k === 'page'
        ? /^[1-9]\d{0,4}$/.test(v) && Number(v) <= 10000
        : k === 'size' && /^[1-9]\d?$/.test(v) && Number(v) <= 50;
    if (keys.has(k) || !valid)
      throw createError({ status: 400, message: 'Invalid participation query' });
    keys.add(k);
  }
}
export function participationResponse(round: string, status: number, data: unknown) {
  try {
    if (status !== 200) throw new Error();
    return { status: 200, data: participationPage(data, round.toLowerCase()) };
  } catch {
    throw createError({ status: 502, message: 'Invalid participation response' });
  }
}
