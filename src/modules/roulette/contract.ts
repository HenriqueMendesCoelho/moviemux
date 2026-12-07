export const RULES = ['ALL', 'ALL_PUBLIC', 'SELECTED'] as const;
export type Rule = (typeof RULES)[number];
export type State = 'INVITED' | 'READY';
export const LIMIT = 30;
const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const isId = (v: unknown): v is string => typeof v === 'string' && uuid.test(v);
export const isRule = (v: unknown): v is Rule => (RULES as readonly unknown[]).includes(v);
const isState = (v: unknown): v is State => v === 'INVITED' || v === 'READY';
const name = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.trim().length > 0 &&
  Array.from(v).length <= 150 &&
  !v.includes('@') &&
  !/[\p{Cc}\p{Cs}]/u.test(v);
const time = (v: unknown): v is string =>
  typeof v === 'string' &&
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/.test(v) &&
  Number.isFinite(Date.parse(v));
const int = (v: unknown, min: number, max: number): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
const obj = (v: unknown, fields: string[]) => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return;
  const row = v as Record<string, unknown>;
  return Object.keys(row).length === fields.length && fields.every((k) => Object.hasOwn(row, k))
    ? row
    : undefined;
};
export interface Summary {
  id: string;
  rule: Rule;
  host: boolean;
  state: State;
  expires_at: string;
}
export interface Lobby {
  can_create: boolean;
  events: Summary[];
}
export interface Member {
  membership_id: string;
  name: string;
}
export interface MemberPage {
  items: Member[];
  next_cursor: string | null;
}
export interface OwnList {
  id: string;
  name: string;
  shareable: boolean;
}
export interface Participant extends Member {
  state: State;
  host: boolean;
}
export interface Winner {
  tmdb_id: number;
  title: string | null;
  title_english: string | null;
  poster_path: string | null;
  revision: number;
}
export interface Room extends Summary {
  revision: number;
  ready_count: number;
  participants: Participant[];
  selected_lists: string[];
  winner: Winner | null;
}
export function idList(v: unknown, max = LIMIT): v is string[] {
  return Array.isArray(v) && v.length <= max && v.every(isId) && new Set(v).size === v.length;
}
function summary(row: Record<string, unknown>): Summary | undefined {
  if (
    !isId(row.id) ||
    !isRule(row.rule) ||
    !isState(row.state) ||
    typeof row.host !== 'boolean' ||
    !time(row.expires_at)
  )
    return;
  return {
    id: row.id,
    rule: row.rule,
    state: row.state,
    host: row.host,
    expires_at: row.expires_at,
  };
}
export function readLobby(v: unknown): Lobby | undefined {
  const row = obj(v, ['can_create', 'events']);
  if (
    !row ||
    typeof row.can_create !== 'boolean' ||
    !Array.isArray(row.events) ||
    row.events.length > 10
  )
    return;
  const events: Summary[] = [];
  for (const e of row.events) {
    const entry = obj(e, ['id', 'rule', 'host', 'state', 'expires_at']);
    const item = entry && summary(entry);
    if (!item || events.some((x) => x.id === item.id)) return;
    events.push(item);
  }
  return { can_create: row.can_create, events };
}
function member(v: unknown, participant = false): Member | Participant | undefined {
  const row = obj(
    v,
    participant ? ['membership_id', 'name', 'state', 'host'] : ['membership_id', 'name'],
  );
  if (!row || !isId(row.membership_id) || !name(row.name)) return;
  if (participant) {
    if (!isState(row.state) || typeof row.host !== 'boolean') return;
    return { membership_id: row.membership_id, name: row.name, state: row.state, host: row.host };
  }
  return { membership_id: row.membership_id, name: row.name };
}
export function readMemberPage(v: unknown, after?: string): MemberPage | undefined {
  const row = obj(v, ['items', 'next_cursor']);
  if (!row || !Array.isArray(row.items) || row.items.length > 50) return;
  const items: Member[] = [];
  let prev = after;
  for (const e of row.items) {
    const item = member(e);
    if (!item || (prev !== undefined && item.membership_id <= prev)) return;
    items.push(item);
    prev = item.membership_id;
  }
  if (
    row.next_cursor !== null &&
    (!isId(row.next_cursor) ||
      row.items.length !== 50 ||
      row.next_cursor !== items.at(-1)?.membership_id)
  )
    return;
  return { items, next_cursor: row.next_cursor as string | null };
}
export function readOwnLists(v: unknown): OwnList[] | undefined {
  if (!Array.isArray(v) || v.length > LIMIT) return;
  const items: OwnList[] = [];
  for (const e of v) {
    const row = obj(e, ['id', 'name', 'shareable']);
    if (
      !row ||
      !isId(row.id) ||
      !name(row.name) ||
      typeof row.shareable !== 'boolean' ||
      items.some((x) => x.id === row.id)
    )
      return;
    items.push({ id: row.id, name: row.name, shareable: row.shareable });
  }
  return items;
}
const optionalTitle = (v: unknown): v is string | null =>
  v === null ||
  (typeof v === 'string' && Array.from(v).length <= 150 && !/[\p{Cc}\p{Cs}]/u.test(v));
export function readRoom(v: unknown, expectedId?: string): Room | undefined {
  const row = obj(v, [
    'id',
    'rule',
    'host',
    'state',
    'expires_at',
    'revision',
    'ready_count',
    'participants',
    'selected_lists',
    'winner',
  ]);
  const base = row && summary(row);
  if (
    !row ||
    !base ||
    (expectedId !== undefined && base.id !== expectedId) ||
    !int(row.revision, 0, 200) ||
    !int(row.ready_count, 0, LIMIT) ||
    !Array.isArray(row.participants) ||
    row.participants.length > LIMIT ||
    !idList(row.selected_lists)
  )
    return;
  const participants: Participant[] = [];
  for (const entry of row.participants) {
    const item = member(entry, true) as Participant | undefined;
    if (!item || participants.some((p) => p.membership_id === item.membership_id)) return;
    participants.push(item);
  }
  if (
    participants.filter((p) => p.host).length !== 1 ||
    participants.filter((p) => p.state === 'READY').length !== row.ready_count ||
    (base.state === 'INVITED' && row.selected_lists.length !== 0) ||
    (base.state === 'READY' && row.selected_lists.length === 0)
  )
    return;
  let winner: Winner | null = null;
  if (row.revision > 0) {
    const w = obj(row.winner, ['tmdb_id', 'title', 'title_english', 'poster_path', 'revision']);
    if (
      !w ||
      !int(w.tmdb_id, 1, Number.MAX_SAFE_INTEGER) ||
      !optionalTitle(w.title) ||
      !optionalTitle(w.title_english) ||
      !(
        w.poster_path === null ||
        (typeof w.poster_path === 'string' && /^\/[A-Za-z0-9._-]{1,180}$/.test(w.poster_path))
      ) ||
      w.revision !== row.revision
    )
      return;
    winner = {
      tmdb_id: w.tmdb_id,
      title: w.title,
      title_english: w.title_english,
      poster_path: w.poster_path as string | null,
      revision: row.revision,
    };
  } else if (row.winner !== null) return;
  return {
    ...base,
    revision: row.revision,
    ready_count: row.ready_count,
    participants,
    selected_lists: row.selected_lists,
    winner,
  };
}
export type Operation =
  'lobby' | 'candidates' | 'lists' | 'create' | 'room' | 'consent' | 'spin' | 'leave' | 'close';
export function rouletteOperation(
  path: string,
  method: string,
): { operation: Operation; event?: string } | undefined {
  const match = /^\/movies\/collections\/([^/]+)\/roulette(?:\/([^/]+))?(?:\/([^/]+))?$/.exec(path);
  if (!match || !isId(match[1])) return;
  const [, , event, action] = match;
  if (!event)
    return method === 'GET'
      ? { operation: 'lobby' }
      : method === 'POST'
        ? { operation: 'create' }
        : undefined;
  if (event === 'candidates' && !action && method === 'GET') return { operation: 'candidates' };
  if (event === 'lists' && !action && method === 'GET') return { operation: 'lists' };
  if (!isId(event)) return;
  if (!action)
    return method === 'GET'
      ? { operation: 'room', event }
      : method === 'DELETE'
        ? { operation: 'close', event }
        : undefined;
  if (action === 'consent' && method === 'PUT') return { operation: 'consent', event };
  if (action === 'spin' && method === 'POST') return { operation: 'spin', event };
  if (action === 'participation' && method === 'DELETE') return { operation: 'leave', event };
}
export function rouletteRequest(
  operation: Operation,
  v: unknown,
): Record<string, unknown> | undefined {
  if (operation === 'create') {
    const r = obj(v, ['rule', 'invitees']);
    if (r && isRule(r.rule) && idList(r.invitees, 29))
      return { rule: r.rule, invitees: r.invitees };
  }
  if (operation === 'consent') {
    const r = obj(v, ['accepted', 'list_ids']);
    if (r && r.accepted === true && idList(r.list_ids) && r.list_ids.length)
      return { accepted: true, list_ids: r.list_ids };
  }
  if (operation === 'spin') {
    const r = obj(v, ['expected_revision']);
    if (r && int(r.expected_revision, 0, 199)) return { expected_revision: r.expected_revision };
  }
}
export function rouletteResponse(operation: Operation, v: unknown, event?: string, after?: string) {
  if (operation === 'lobby') return readLobby(v);
  if (operation === 'candidates') return readMemberPage(v, after);
  if (operation === 'lists') return readOwnLists(v);
  if (['room', 'create', 'consent', 'spin'].includes(operation)) return readRoom(v, event);
}
