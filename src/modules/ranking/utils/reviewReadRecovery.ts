import { isAxiosError } from 'axios';

/** Only a safe GET with an observable transient transport failure may be retried. */
export function retryInitialReviewRead(error: unknown): boolean {
  if (!isAxiosError(error)) return false;
  if (!error.response)
    return ['ERR_NETWORK', 'ECONNABORTED', 'ETIMEDOUT'].includes(error.code || '');
  const { status, data } = error.response;
  if (![408, 500, 502, 503, 504].includes(status)) return false;
  if (data && typeof data === 'object') {
    const payload = data as {
      message?: unknown;
      statusMessage?: unknown;
      data?: { code?: unknown };
    };
    if (payload.data?.code) return false;
    for (const value of [payload.message, payload.statusMessage]) {
      if (typeof value === 'string' && /invalid|unexpected|too large|unconfirmed/i.test(value))
        return false;
    }
  }
  return true;
}

export function waitForReviewRecovery(signal: AbortSignal, delay = 400): Promise<boolean> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve(false);
    const abort = () => {
      clearTimeout(timer);
      resolve(false);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve(!signal.aborted);
    }, delay);
    signal.addEventListener('abort', abort, { once: true });
  });
}
