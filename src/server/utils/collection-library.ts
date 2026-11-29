import { createError } from 'nuxt/server';
import {
  libraryPage,
  libraryDetail,
  libraryRoundPage,
  orders,
} from '../../modules/ranking/utils/collectionLibraryContract';
const uuid = '[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}';
const pattern = new RegExp(`^/rankings/${uuid}/library(?:/(${uuid})(/rounds)?)?$`);
export function collectionLibraryOperation(path: string, method: string) {
  const m = pattern.exec(path);
  return method === 'GET' && m ? { entry: m[1], rounds: Boolean(m[2]) } : null;
}
export function invalidLibrary(): never {
  throw createError({
    status: 400,
    message: 'Invalid collection query',
    data: { code: 'ranking.invalid_page' },
  });
}
export function collectionLibraryQuery(
  operation: { entry?: string; rounds?: boolean },
  query: URLSearchParams,
  hasQueryDelimiter: boolean,
) {
  if (operation.rounds) {
    const seen = new Set<string>();
    for (const [k, v] of query) {
      if (
        seen.has(k) ||
        !(
          (k === 'before' && /^[1-9][0-9]{0,15}$/.test(v) && Number.isSafeInteger(Number(v))) ||
          (k === 'limit' && /^(?:[1-9][0-9]?|100)$/.test(v))
        )
      )
        invalidLibrary();
      seen.add(k);
    }
    return;
  }
  if (operation.entry) {
    if (query.size || hasQueryDelimiter) invalidLibrary();
    return;
  }
  const seen = new Set<string>();
  for (const [name, value] of query) {
    const valid =
      name === 'title'
        ? Array.from(value).length <= 150
        : name === 'genres'
          ? /^(?:[1-9]\d*(?:,[1-9]\d*){0,19})?$/.test(value) && value.length <= 400
          : name === 'sort'
            ? (orders as readonly string[]).includes(value)
            : name === 'page'
              ? /^[1-9]\d{0,3}$/.test(value) && Number(value) <= 3334
              : name === 'size'
                ? /^[1-9]\d?$/.test(value) && Number(value) <= 30
                : name === 'language'
                  ? ['pt-BR', 'en'].includes(value)
                  : false;
    if (!valid || seen.has(name)) invalidLibrary();
    seen.add(name);
  }
}
export function collectionLibraryResponse(
  operation: { entry?: string; rounds?: boolean },
  status: number,
  data: unknown,
) {
  try {
    if (status !== 200) throw new Error();
    return {
      status: 200,
      data: operation.rounds
        ? libraryRoundPage(data)
        : operation.entry
          ? libraryDetail(data, operation.entry)
          : libraryPage(data),
    };
  } catch {
    throw createError({ status: 502, message: 'Invalid collection library response' });
  }
}
