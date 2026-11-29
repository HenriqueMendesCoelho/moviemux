import { createError } from 'nuxt/server';
import { collectionStatistics } from '../../modules/ranking/utils/collectionStatisticsContract';
const uuid = '[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}';
const pattern = new RegExp(`^/rankings/${uuid}/statistics$`);
export const collectionStatisticsOperation = (path: string, method: string) =>
  method === 'GET' && pattern.test(path);
export function invalidStatistics(): never {
  throw createError({ status: 400, message: 'Invalid collection statistics request' });
}
export function collectionStatisticsResponse(status: number, data: unknown) {
  try {
    if (status !== 200) throw new Error();
    return { status: 200, data: collectionStatistics(data) };
  } catch {
    throw createError({ status: 502, message: 'Invalid collection statistics response' });
  }
}
