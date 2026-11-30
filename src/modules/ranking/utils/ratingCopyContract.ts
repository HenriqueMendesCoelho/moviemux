export interface RatingCopyScope {
  rankingId: string;
  entryId: string;
  roundId: string;
}
export type RatingCopyPreview =
  | { status: 'READY'; source_score: number; preview_token: string; expires_at: string }
  | {
      status: 'SOURCE_INELIGIBLE' | 'DESTINATION_EXISTS';
      source_score: null;
      preview_token: null;
      expires_at: null;
    };
export interface RatingCopyReceipt {
  round_id: string;
  score: number;
}
export type RatingCopyOperation = 'preview' | 'apply' | 'bulk-preview' | 'bulk-apply';

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function canonicalCopyId(value: unknown): string | undefined {
  return typeof value === 'string' && value.length === 36 && uuid.test(value)
    ? value.toLowerCase()
    : undefined;
}
export function isRatingCopyToken(value: unknown): value is string {
  // 198 bytes, fixed 264-character unpadded Base64URL. The server opens it;
  // the browser and BFF never decode the opaque body.
  return typeof value === 'string' && value.length === 264 && /^[A-Za-z0-9_-]{264}$/.test(value);
}
function score(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 10;
}
function utcInstant(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const m = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d{1,9})?Z$/.exec(value);
  if (!m?.[1] || m[0].length !== value.length) return false;
  const whole = new Date(m[1] + 'Z');
  return Number.isFinite(whole.getTime()) && whole.toISOString().slice(0, 19) === m[1];
}
export function exactRecord(
  value: unknown,
  ...keys: string[]
): Record<string, unknown> | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  return Object.keys(record).length === keys.length &&
    keys.every((key) => Object.hasOwn(record, key))
    ? record
    : undefined;
}
export function parseRatingCopyPreview(value: unknown): RatingCopyPreview | undefined {
  const v = exactRecord(value, 'status', 'source_score', 'preview_token', 'expires_at');
  if (!v) return undefined;
  const { status, source_score, preview_token, expires_at } = v;
  if (
    status === 'READY' &&
    score(source_score) &&
    isRatingCopyToken(preview_token) &&
    utcInstant(expires_at)
  )
    return { status, source_score, preview_token, expires_at };
  if (
    (status === 'SOURCE_INELIGIBLE' || status === 'DESTINATION_EXISTS') &&
    source_score === null &&
    preview_token === null &&
    expires_at === null
  )
    return { status, source_score, preview_token, expires_at };
  return undefined;
}
export function parseRatingCopyReceipt(
  value: unknown,
  round: string,
): RatingCopyReceipt | undefined {
  const v = exactRecord(value, 'round_id', 'score');
  if (!v || v.round_id !== round || canonicalCopyId(round) !== round || !score(v.score))
    return undefined;
  return { round_id: round, score: v.score };
}
export function ratingCopyErrorCode(operation: RatingCopyOperation, status: number, code: unknown) {
  if (status === 400 && code === 'ranking.invalid_rating_copy') return code;
  if (status === 404 && code === 'ranking.not_found') return code;
  if (status === 503 && code === 'ranking.rating_copy_unavailable') return code;
  if (
    (operation === 'apply' || operation === 'bulk-apply') &&
    status === 409 &&
    (code === 'ranking.rating_copy_stale' || code === 'ranking.rating_exists')
  )
    return code;
  return undefined;
}

export interface RatingCopyMapping {
  source_entry_id: string;
  source_round_id: string;
  destination_entry_id: string;
  destination_round_id: string;
}
export interface RatingCopyBatchApplyItem {
  destination_entry_id: string;
  destination_round_id: string;
  preview_token: string;
}
export type RatingCopyBatchStatus =
  'READY' | 'UNAVAILABLE' | 'DESTINATION_EXISTS' | 'SOURCE_INELIGIBLE';
export type RatingCopyBatchPreviewItem = {
  index: number;
  status: RatingCopyBatchStatus;
  source_score: number | null;
};
export type RatingCopyBatchReceiptItem = RatingCopyReceipt & { index: number };

export function parseBatchBody(value: unknown, destination: string, apply: boolean) {
  const body = exactRecord(value, 'source_ranking_id', 'items');
  const source = canonicalCopyId(body?.source_ranking_id);
  if (
    !source ||
    source === destination ||
    !Array.isArray(body?.items) ||
    body.items.length < 1 ||
    body.items.length > 50
  )
    return undefined;
  const seen = new Set<string>();
  const items = [];
  for (const raw of body.items) {
    const v = apply
      ? exactRecord(raw, 'destination_entry_id', 'destination_round_id', 'preview_token')
      : exactRecord(
          raw,
          'source_entry_id',
          'source_round_id',
          'destination_entry_id',
          'destination_round_id',
        );
    const destination_entry_id = canonicalCopyId(v?.destination_entry_id);
    const destination_round_id = canonicalCopyId(v?.destination_round_id);
    if (!destination_entry_id || !destination_round_id || seen.has(destination_round_id))
      return undefined;
    seen.add(destination_round_id);
    if (apply) {
      if (!isRatingCopyToken(v?.preview_token)) return undefined;
      items.push({ destination_entry_id, destination_round_id, preview_token: v.preview_token });
    } else {
      const source_entry_id = canonicalCopyId(v?.source_entry_id);
      const source_round_id = canonicalCopyId(v?.source_round_id);
      if (!source_entry_id || !source_round_id) return undefined;
      items.push({ source_entry_id, source_round_id, destination_entry_id, destination_round_id });
    }
  }
  return { source_ranking_id: source, items };
}
export function parseBatchPreview(
  value: unknown,
  count: number,
): RatingCopyBatchPreviewItem[] | undefined {
  const body = exactRecord(value, 'items');
  if (!Array.isArray(body?.items) || body.items.length !== count) return undefined;
  const result: RatingCopyBatchPreviewItem[] = [];
  for (const [index, item] of body.items.entries()) {
    const v = exactRecord(item, 'index', 'status', 'source_score');
    if (!v || v.index !== index) return undefined;
    const status = v.status;
    if (status === 'READY' && score(v.source_score))
      result.push({ index, status, source_score: v.source_score });
    else if (
      (status === 'UNAVAILABLE' ||
        status === 'DESTINATION_EXISTS' ||
        status === 'SOURCE_INELIGIBLE') &&
      v.source_score === null
    )
      result.push({ index, status, source_score: null });
    else return undefined;
  }
  return result;
}
export function parseBatchReceipt(
  value: unknown,
  rounds: string[],
): RatingCopyBatchReceiptItem[] | undefined {
  const body = exactRecord(value, 'items');
  if (!Array.isArray(body?.items) || body.items.length !== rounds.length) return undefined;
  const result: RatingCopyBatchReceiptItem[] = [];
  for (const [index, item] of body.items.entries()) {
    const v = exactRecord(item, 'index', 'round_id', 'score');
    if (!v || v.index !== index || v.round_id !== rounds[index] || !score(v.score))
      return undefined;
    result.push({ index, round_id: v.round_id as string, score: v.score });
  }
  return result;
}
