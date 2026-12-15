import { localizedMovieSynopsis, type LocalizedMovieSynopsis } from '~/core/i18n/movieSynopsis';
import { avatarForVisibleName } from '../../profile/avatar/visibleProjection';
import { badgeForVisibleName, type BadgeProjection } from '../../progression/utils/badgeProjection';
import { isValidEntryDescription, normalizeEntryDescription } from './entryDescription';
const idPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const orders = [
  'TITLE_ASC',
  'TITLE_DESC',
  'RELEASE_ASC',
  'RELEASE_DESC',
  'RATING_ASC',
  'RATING_DESC',
  'ADDED_ASC',
  'ADDED_DESC',
  'RUNTIME_ASC',
  'RUNTIME_DESC',
] as const;
export type CollectionOrder = (typeof orders)[number];
export type LibraryGenre = { id: number; name: string; tmdb_id: number | null };
export type LibraryCard = {
  entry_id: string;
  movie_id: string;
  tmdb_id: number | null;
  original_title: string | null;
  english_title: string | null;
  portuguese_title: string | null;
  url_image: string | null;
  release_date: string | null;
  runtime: number | null;
  created_at: string;
  rating_total: string;
  rating_votes: string;
  partial: boolean;
  round_count: number;
};
export type LibraryPage = { items: LibraryCard[]; total: number; genres: LibraryGenre[] };
export type LibraryRound = {
  round_id: string;
  number: number;
  description: string | null;
  created_at: string;
  updated_at: string | null;
  revealed: boolean | null;
  can_reveal?: boolean;
};
export type LibraryRoundPage = { items: LibraryRound[]; next_cursor: number | null };
export type LibraryDetail = LocalizedMovieSynopsis & {
  film: LibraryCard;
  description: string | null;
  entry_description?: string | null;
  can_edit_entry_description?: boolean;
  director: string | null;
  imdb_id: string | null;
  portuguese_url_trailer: string | null;
  english_url_trailer: string | null;
  genres: LibraryGenre[];
  repeat_rounds_enabled: boolean;
  latest_round: LibraryRound | null;
  added_by_display_name?: string | null;
  added_by_progression_badge?: BadgeProjection;
  added_by_avatar_url?: string;
  added_by_public_code?: string | null;
  added_by_deleted?: boolean;
};
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid collection library projection');
}
function record(v: unknown): Record<string, unknown> {
  check(v && typeof v === 'object' && !Array.isArray(v));
  return v as Record<string, unknown>;
}
const id = (v: unknown) => typeof v === 'string' && idPattern.test(v);
const text = (v: unknown) => v === null || typeof v === 'string';
const integer = (v: unknown) => v === null || Number.isSafeInteger(v);
const natural = (v: unknown) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
function genres(v: unknown): LibraryGenre[] {
  check(Array.isArray(v));
  return v.map((g) => {
    const x = record(g);
    check(natural(x.id) && typeof x.name === 'string' && integer(x.tmdb_id));
    return { id: x.id as number, name: x.name, tmdb_id: x.tmdb_id as number | null };
  });
}
export function libraryCard(v: unknown): LibraryCard {
  const x = record(v);
  check(
    id(x.entry_id) &&
      id(x.movie_id) &&
      integer(x.tmdb_id) &&
      integer(x.runtime) &&
      typeof x.created_at === 'string' &&
      Number.isFinite(Date.parse(x.created_at)) &&
      typeof x.rating_total === 'string' &&
      /^-?\d{1,40}$/.test(x.rating_total) &&
      typeof x.rating_votes === 'string' &&
      /^\d{1,40}$/.test(x.rating_votes) &&
      (BigInt(x.rating_votes) !== 0n || BigInt(x.rating_total) === 0n) &&
      typeof x.partial === 'boolean' &&
      natural(x.round_count),
  );
  const keys = [
    'entry_id',
    'movie_id',
    'tmdb_id',
    'original_title',
    'english_title',
    'portuguese_title',
    'url_image',
    'release_date',
    'runtime',
    'created_at',
    'rating_total',
    'rating_votes',
    'partial',
    'round_count',
  ];
  for (const k of [
    'original_title',
    'english_title',
    'portuguese_title',
    'url_image',
    'release_date',
  ])
    check(text(x[k]));
  return Object.fromEntries(keys.map((k) => [k, x[k]])) as unknown as LibraryCard;
}
export function libraryPage(v: unknown): LibraryPage {
  const x = record(v);
  check(
    Array.isArray(x.items) &&
      x.items.length <= 30 &&
      natural(x.total) &&
      x.items.length <= Number(x.total),
  );
  return { items: x.items.map(libraryCard), total: x.total as number, genres: genres(x.genres) };
}
export function libraryRound(value: unknown): LibraryRound {
  const v = record(value);
  check(
    id(v.round_id) &&
      natural(v.number) &&
      Number(v.number) > 0 &&
      text(v.description) &&
      typeof v.created_at === 'string' &&
      Number.isFinite(Date.parse(v.created_at)) &&
      text(v.updated_at) &&
      (v.revealed === null || typeof v.revealed === 'boolean'),
  );
  return {
    round_id: v.round_id,
    number: v.number,
    description: v.description,
    created_at: v.created_at,
    updated_at: v.updated_at,
    revealed: v.revealed,
    ...(typeof v.can_reveal === 'boolean'
      ? { can_reveal: v.revealed === false && v.can_reveal }
      : {}),
  } as LibraryRound;
}
export function libraryRoundPage(value: unknown): LibraryRoundPage {
  const v = record(value);
  check(
    Array.isArray(v.items) &&
      v.items.length <= 100 &&
      (v.next_cursor === null || (natural(v.next_cursor) && Number(v.next_cursor) > 0)),
  );
  const items = v.items.map(libraryRound);
  check(
    items.every((r, i) => i === 0 || r.number < items[i - 1]!.number) &&
      (v.next_cursor === null || items.at(-1)?.number === v.next_cursor),
  );
  return { items, next_cursor: v.next_cursor as number | null };
}
export function libraryDetail(v: unknown, entry: string): LibraryDetail {
  const x = record(v),
    film = libraryCard(x.film);
  check(
    film.entry_id.toLowerCase() === entry.toLowerCase() &&
      typeof x.repeat_rounds_enabled === 'boolean',
  );
  const latest = x.latest_round === null ? null : libraryRound(x.latest_round);
  const keys = [
    'description',
    'director',
    'imdb_id',
    'portuguese_url_trailer',
    'english_url_trailer',
  ];
  for (const k of keys) check(text(x[k]));
  return {
    film,
    ...localizedMovieSynopsis(x),
    genres: genres(x.genres),
    repeat_rounds_enabled: x.repeat_rounds_enabled,
    latest_round: latest,
    ...(x.entry_description === null ||
    (typeof x.entry_description === 'string' && isValidEntryDescription(x.entry_description))
      ? { entry_description: x.entry_description }
      : {}),
    ...(typeof x.can_edit_entry_description === 'boolean' &&
    (x.entry_description === null ||
      (typeof x.entry_description === 'string' && isValidEntryDescription(x.entry_description)))
      ? { can_edit_entry_description: x.can_edit_entry_description }
      : {}),
    ...(x.added_by_display_name === null ||
    (typeof x.added_by_display_name === 'string' && !x.added_by_display_name.includes('@'))
      ? { added_by_display_name: x.added_by_display_name }
      : {}),
    ...(x.added_by_public_code === null || id(x.added_by_public_code)
      ? { added_by_public_code: x.added_by_public_code }
      : {}),
    ...(() => {
      const avatar = avatarForVisibleName(
        x.added_by_avatar_url,
        x.added_by_display_name,
        x.added_by_deleted === true,
      );
      return avatar ? { added_by_avatar_url: avatar } : {};
    })(),
    ...(typeof x.added_by_deleted === 'boolean' ? { added_by_deleted: x.added_by_deleted } : {}),
    ...(() => {
      const badge = badgeForVisibleName(
        x.added_by_progression_badge,
        x.added_by_display_name,
        x.added_by_deleted === true,
      );
      return badge ? { added_by_progression_badge: badge } : {};
    })(),
    ...Object.fromEntries(keys.map((k) => [k, x[k]])),
  } as LibraryDetail;
}

export function entryDescriptionReceipt(value: unknown): string | null {
  const x = record(value);
  const note = x.entry_description;
  check(note === null || (typeof note === 'string' && isValidEntryDescription(note)));
  return typeof note === 'string' ? normalizeEntryDescription(note) : null;
}
