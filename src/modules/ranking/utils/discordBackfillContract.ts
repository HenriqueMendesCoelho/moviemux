const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const discordBackfillModes = ['SEND_MISSING', 'REFRESH_EXISTING', 'RETRY_FAILED'] as const;
export type DiscordBackfillMode = (typeof discordBackfillModes)[number];
export const discordBackfillStatuses = [
  'UNSENT',
  'QUEUED',
  'SYNCED',
  'EXHAUSTED',
  'UNCERTAIN',
  'CONCEALED',
] as const;
export type DiscordBackfillStatus = (typeof discordBackfillStatuses)[number];
export const discordBackfillOutcomes = [
  'QUEUED',
  'ALREADY_QUEUED',
  'ALREADY_SYNCED',
  'EXHAUSTED',
  'UNCERTAIN',
  'NOT_ELIGIBLE',
  'CONCEALED_ACCEPTED',
] as const;
export type DiscordBackfillOutcome = (typeof discordBackfillOutcomes)[number];
export type DiscordBackfillItem = {
  roundId: string;
  entryId: string;
  title: string;
  roundNumber: number;
  status: DiscordBackfillStatus;
};
export type DiscordBackfillPage = {
  revision: string | null;
  dispatchEnabled: boolean;
  items: DiscordBackfillItem[];
  nextAfter: string | null;
};
export type DiscordBackfillPreview = { limit?: number; after?: string; entryId?: string };
export type DiscordBackfillRequest = {
  revision: string;
  mode: DiscordBackfillMode;
  roundIds: string[];
};
export type DiscordBackfillResult = {
  revision: string;
  items: { roundId: string; status: DiscordBackfillOutcome }[];
};

function invalid(): never {
  throw new Error('Invalid Discord history contract');
}
function record(value: unknown, keys: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  if (Object.keys(value).length !== keys.length || !keys.every((key) => Object.hasOwn(value, key)))
    return invalid();
  return value as Record<string, unknown>;
}
export function discordBackfillId(value: unknown): string {
  if (typeof value !== 'string' || !uuid.test(value)) return invalid();
  return value.toLowerCase();
}
function enumeration<T extends readonly string[]>(value: unknown, values: T): T[number] {
  if (typeof value !== 'string' || !values.includes(value)) return invalid();
  return value as T[number];
}
export function discordBackfillQuery(
  input: DiscordBackfillPreview,
): Required<Pick<DiscordBackfillPreview, 'limit'>> & Omit<DiscordBackfillPreview, 'limit'> {
  const limit = input.limit ?? 50;
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) return invalid();
  return {
    limit,
    ...(input.after === undefined ? {} : { after: discordBackfillId(input.after) }),
    ...(input.entryId === undefined ? {} : { entryId: discordBackfillId(input.entryId) }),
  };
}
export function discordBackfillRequest(value: unknown): DiscordBackfillRequest {
  const v = record(value, ['revision', 'mode', 'roundIds']);
  if (!Array.isArray(v.roundIds) || v.roundIds.length < 1 || v.roundIds.length > 50)
    return invalid();
  const roundIds = v.roundIds.map(discordBackfillId);
  if (new Set(roundIds).size !== roundIds.length) return invalid();
  return {
    revision: discordBackfillId(v.revision),
    mode: enumeration(v.mode, discordBackfillModes),
    roundIds,
  };
}
export function discordBackfillPage(
  value: unknown,
  input: DiscordBackfillPreview = {},
): DiscordBackfillPage {
  const query = discordBackfillQuery(input);
  const v = record(value, ['revision', 'dispatchEnabled', 'items', 'nextAfter']);
  if (
    typeof v.dispatchEnabled !== 'boolean' ||
    !Array.isArray(v.items) ||
    v.items.length > query.limit
  )
    return invalid();
  const revision = v.revision === null ? null : discordBackfillId(v.revision);
  const nextAfter = v.nextAfter === null ? null : discordBackfillId(v.nextAfter);
  if (!revision && (v.dispatchEnabled || v.items.length || nextAfter)) return invalid();
  let previous = query.after;
  const items = v.items.map((value): DiscordBackfillItem => {
    const item = record(value, ['roundId', 'entryId', 'title', 'roundNumber', 'status']);
    const roundId = discordBackfillId(item.roundId);
    const entryId = discordBackfillId(item.entryId);
    if (
      (previous !== undefined && roundId <= previous) ||
      (query.entryId !== undefined && entryId !== query.entryId) ||
      typeof item.title !== 'string' ||
      item.title.length < 1 ||
      item.title.length > 300 ||
      typeof item.roundNumber !== 'number' ||
      !Number.isSafeInteger(item.roundNumber) ||
      item.roundNumber < 1
    )
      return invalid();
    previous = roundId;
    return {
      roundId,
      entryId,
      title: item.title,
      roundNumber: item.roundNumber,
      status: enumeration(item.status, discordBackfillStatuses),
    };
  });
  if (nextAfter !== null && (items.length !== query.limit || nextAfter !== previous))
    return invalid();
  return { revision, dispatchEnabled: v.dispatchEnabled, items, nextAfter };
}
export function discordBackfillResult(
  value: unknown,
  expected: DiscordBackfillRequest,
): DiscordBackfillResult {
  const request = discordBackfillRequest(expected);
  const v = record(value, ['revision', 'items']);
  const revision = discordBackfillId(v.revision);
  if (
    revision !== request.revision ||
    !Array.isArray(v.items) ||
    v.items.length !== request.roundIds.length
  )
    return invalid();
  const items = v.items.map((value, index) => {
    const item = record(value, ['roundId', 'status']);
    const roundId = discordBackfillId(item.roundId);
    if (roundId !== request.roundIds[index]) return invalid();
    return { roundId, status: enumeration(item.status, discordBackfillOutcomes) };
  });
  return { revision, items };
}
export function eligibleDiscordBackfill(status: DiscordBackfillStatus, mode: DiscordBackfillMode) {
  switch (mode) {
    case 'SEND_MISSING':
      return status === 'UNSENT' || status === 'CONCEALED';
    case 'REFRESH_EXISTING':
      return status === 'SYNCED' || status === 'CONCEALED';
    case 'RETRY_FAILED':
      return status === 'EXHAUSTED';
  }
}
export function discordBackfillBatches(ids: readonly string[]): string[][] {
  const normalized = ids.map(discordBackfillId);
  if (new Set(normalized).size !== normalized.length) return invalid();
  return Array.from({ length: Math.ceil(normalized.length / 50) }, (_, i) =>
    normalized.slice(i * 50, (i + 1) * 50),
  );
}
