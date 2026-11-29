import { createError } from 'nuxt/server';
import {
  catalogEditDetail,
  catalogEditInput,
} from '../../modules/ranking/utils/adminCatalogEditContract';
const uuid = '[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}';
const pattern = new RegExp(`^/restricted/movies/catalog/(${uuid})$`);
export function adminCatalogEditOperation(path: string, method: string) {
  return ['GET', 'PUT'].includes(method) ? pattern.exec(path)?.[1] : undefined;
}
export function invalidCatalogEdit(): never {
  throw createError({ status: 400, message: 'Invalid catalog metadata request' });
}
export function adminCatalogEditBody(raw: string | undefined, type: string | undefined) {
  try {
    if (!raw || type !== 'application/json') throw new Error();
    return JSON.stringify(catalogEditInput(JSON.parse(raw)));
  } catch {
    invalidCatalogEdit();
  }
}
export function adminCatalogEditResponse(movie: string, status: number, data: unknown) {
  try {
    if (status !== 200) throw new Error();
    return { status: 200, data: catalogEditDetail(data, movie) };
  } catch {
    throw createError({ status: 502, message: 'Invalid catalog metadata response' });
  }
}
