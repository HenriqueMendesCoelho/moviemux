import { createError } from 'nuxt/server';
const id = '[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}';
const pattern = new RegExp(`^/rankings/${id}/entries/${id}/rounds/(${id})/reveal$`);
export function roundRevealOperation(path: string, method: string) {
  return method === 'POST' ? pattern.exec(path)?.[1] : undefined;
}
export function invalidRoundReveal(): never {
  throw createError({
    status: 400,
    message: 'Invalid round reveal request',
    data: { code: 'ranking.invalid_round_reveal' },
  });
}
export function roundRevealResponse(round: string, status: number, raw: string) {
  try {
    const v = JSON.parse(raw) as Record<string, unknown> | null;
    if (
      status !== 200 ||
      !v ||
      Object.keys(v).length !== 3 ||
      [...raw.matchAll(/"\s*:\s*/g)].length !== 3 ||
      v.round_id !== round.toLowerCase() ||
      typeof v.round_number !== 'number' ||
      !Number.isSafeInteger(v.round_number) ||
      v.round_number < 1 ||
      v.revealed !== true
    )
      throw new Error();
    return {
      status: 200,
      data: { round_id: v.round_id, round_number: v.round_number, revealed: true },
    };
  } catch {
    throw createError({ status: 502, message: 'Unconfirmed round reveal' });
  }
}
