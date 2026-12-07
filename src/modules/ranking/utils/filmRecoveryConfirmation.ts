import { canonicalCopyId, exactRecord } from './ratingCopyContract';

export interface FilmRecoveryReceipt {
  code: 'ranking.entry_recovery_required';
  movie_id: string;
  entry_id: string;
  removal_token: string;
}
export function recoveryReceipt(status: number, value: unknown): FilmRecoveryReceipt | undefined {
  if (status !== 409) return;
  const receipt = exactRecord(value, 'code', 'movie_id', 'entry_id', 'removal_token');
  if (
    receipt?.code !== 'ranking.entry_recovery_required' ||
    !canonicalCopyId(receipt.movie_id) ||
    !canonicalCopyId(receipt.entry_id) ||
    !canonicalCopyId(receipt.removal_token)
  )
    return;
  return {
    code: 'ranking.entry_recovery_required',
    movie_id: canonicalCopyId(receipt.movie_id)!,
    entry_id: canonicalCopyId(receipt.entry_id)!,
    removal_token: canonicalCopyId(receipt.removal_token)!,
  };
}

export class FilmRecoveryRequired extends Error {
  constructor(readonly receipt: FilmRecoveryReceipt) {
    super('Explicit film recovery confirmation required');
    this.name = 'FilmRecoveryRequired';
  }
}
export function recoveryFromError(error: unknown): FilmRecoveryReceipt | undefined {
  if (error instanceof FilmRecoveryRequired) return error.receipt;
  const response = (error as { response?: { status?: number; data?: { data?: unknown } } })
    ?.response;
  return recoveryReceipt(response?.status ?? 0, response?.data?.data);
}

/** One initial request and, only after explicit confirmation and fresh scope, one recovery request. */
export async function confirmFilmRecovery<T extends { entryId: string; disposition: string }>(
  attach: () => Promise<T>,
  ask: () => Promise<boolean>,
  valid: () => boolean,
  recover: (receipt: FilmRecoveryReceipt) => Promise<T>,
  expectedMovie?: string,
): Promise<T | undefined> {
  let receipt: FilmRecoveryReceipt;
  try {
    return await attach();
  } catch (error) {
    const parsed = recoveryFromError(error);
    if (!parsed || (expectedMovie && parsed.movie_id !== expectedMovie)) throw error;
    receipt = parsed;
  }
  if (!valid() || !(await ask()) || !valid()) return;
  // Never retry, re-prompt, or initiate a fresh attach if this receipt is stale.
  const result = await recover(receipt);
  if (result.entryId !== receipt.entry_id || result.disposition !== 'existing')
    throw new Error('Unconfirmed film recovery result');
  return result;
}
