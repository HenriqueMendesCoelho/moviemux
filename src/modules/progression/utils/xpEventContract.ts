import { isProgressionId } from './progressionContract';

export type XpSchedule = { title: string; starts_at: string; ends_at: string };
export type XpEvent = XpSchedule & { id: string; canceled_at: string | null };

const object = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

function validUtc(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const date = /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.\d{1,9})?Z$/.exec(value);
  return Boolean(
    date &&
    Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 19) === date[1],
  );
}
function schedule(row: Record<string, unknown>): XpSchedule | undefined {
  const { title, starts_at, ends_at } = row;
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    title.trim() !== title ||
    [...title].length > 80 ||
    /[\p{Cc}\p{Cs}]/u.test(title) ||
    !validUtc(starts_at) ||
    !validUtc(ends_at) ||
    Date.parse(starts_at) >= Date.parse(ends_at)
  )
    return;
  return { title, starts_at, ends_at };
}
export function readXpSchedule(value: unknown) {
  const row = object(value);
  if (row && Object.keys(row).length === 3) return schedule(row);
}
export function readXpEvent(value: unknown): XpEvent | undefined {
  const row = object(value);
  if (
    !row ||
    Object.keys(row).length !== 5 ||
    !isProgressionId(row.id) ||
    (row.canceled_at !== null && !validUtc(row.canceled_at))
  )
    return;
  const window = schedule(row);
  if (window) return { ...window, id: row.id, canceled_at: row.canceled_at };
}
export function readXpEvents(value: unknown): XpEvent[] | undefined {
  const items = value;
  if (!Array.isArray(items) || items.length > 100) return;
  const results: XpEvent[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    const event = readXpEvent(item);
    if (!event || seen.has(event.id)) return;
    seen.add(event.id);
    results.push(event);
  }
  return results;
}
export function readActiveXpEvent(value: unknown): XpEvent | null | undefined {
  const row = object(value);
  if (row && Object.keys(row).length === 1 && Object.hasOwn(row, 'event')) {
    return row.event === null ? null : readXpEvent(row.event);
  }
}
export function localXpInstant(input: string) {
  if (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(input)) return;
  const date = new Date(input);
  if (!Number.isFinite(date.getTime())) return;
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  if (local.toISOString().slice(0, 16) === input) return date.toISOString();
}
