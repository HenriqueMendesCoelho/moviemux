import { createError } from 'nuxt/server';
import { ownRatingRecovery } from '../../modules/ranking/utils/ownRatingRecoveryContract';
const id = '[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}';
const pattern = new RegExp(`^/rankings/${id}/rounds/(${id})/rating/me(/restore)?$`);
export function ownRatingRecoveryOperation(path: string, method: string) {
  const match = pattern.exec(path);
  if (!match?.[1]) return null;
  if (method === 'DELETE' && !match[2]) return { round: match[1], mode: 'remove' as const };
  if (method === 'POST' && match[2]) return { round: match[1], mode: 'restore' as const };
  return null;
}
export function invalidRatingRecovery(): never {
  throw createError({ status: 400, message: 'Invalid own-rating recovery request' });
}
export function ownRatingRecoveryResponse(
  operation: NonNullable<ReturnType<typeof ownRatingRecoveryOperation>>,
  status: number,
  data: unknown,
) {
  try {
    if (status !== 200) throw new Error();
    return {
      status: 200,
      data: ownRatingRecovery(data, operation.round.toLowerCase(), operation.mode),
    };
  } catch {
    throw createError({ status: 502, message: 'Invalid own-rating recovery response' });
  }
}
