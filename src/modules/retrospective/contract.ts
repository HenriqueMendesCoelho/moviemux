export const scopeId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const count = (v: unknown): v is number =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const score = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 10;
const label = (v: unknown): v is string | null =>
  v === null || (typeof v === 'string' && v.length <= 512);
function record(v: unknown, keys: string[]) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return;
  const r = v as Record<string, unknown>;
  if (Object.keys(r).length === keys.length && keys.every((k) => Object.hasOwn(r, k))) return r;
}
export interface Retrospective {
  year: number;
  collection_id: string | null;
  partial: boolean;
  rating_count: number;
  film_count: number;
  rated_round_count: number;
  estimated_minutes: number;
  average_rating: number | null;
  months: { month: number; count: number }[];
  top_films: {
    movie_id: string;
    portuguese_title: string | null;
    english_title: string | null;
    poster_path: string | null;
    rating_count: number;
    average_rating: number;
  }[];
}
export function readRetrospective(
  value: unknown,
  year: number,
  collection: string | null,
): Retrospective | undefined {
  const r = record(value, [
    'year',
    'collection_id',
    'partial',
    'rating_count',
    'film_count',
    'rated_round_count',
    'estimated_minutes',
    'average_rating',
    'months',
    'top_films',
  ]);
  if (
    !r ||
    r.year !== year ||
    r.collection_id !== collection ||
    typeof r.partial !== 'boolean' ||
    !count(r.rating_count) ||
    !count(r.film_count) ||
    !count(r.rated_round_count) ||
    !count(r.estimated_minutes) ||
    r.film_count > r.rated_round_count ||
    r.rated_round_count > r.rating_count ||
    !(r.average_rating === null || score(r.average_rating)) ||
    !Array.isArray(r.months) ||
    r.months.length !== 12 ||
    !Array.isArray(r.top_films) ||
    r.top_films.length > 5
  )
    return;
  const months = r.months.map((m, i) => {
    const row = record(m, ['month', 'count']);
    return row?.month === i + 1 && count(row.count)
      ? { month: i + 1, count: row.count }
      : undefined;
  });
  if (months.some((m) => !m) || months.reduce((n, m) => n + (m?.count ?? 0), 0) !== r.rating_count)
    return;
  const films = r.top_films.map((f) => {
    const row = record(f, [
      'movie_id',
      'portuguese_title',
      'english_title',
      'poster_path',
      'rating_count',
      'average_rating',
    ]);
    if (
      !row ||
      typeof row.movie_id !== 'string' ||
      !scopeId.test(row.movie_id) ||
      !label(row.portuguese_title) ||
      !label(row.english_title) ||
      !label(row.poster_path) ||
      !count(row.rating_count) ||
      row.rating_count === 0 ||
      !score(row.average_rating)
    )
      return;
    return {
      movie_id: row.movie_id,
      portuguese_title: row.portuguese_title,
      english_title: row.english_title,
      poster_path: row.poster_path,
      rating_count: row.rating_count,
      average_rating: row.average_rating,
    };
  });
  if (
    films.some((f) => !f) ||
    new Set(films.map((f) => f?.movie_id)).size !== films.length ||
    films.length !== Math.min(r.film_count, 5) ||
    films.reduce((total, item) => total + (item?.rating_count ?? 0), 0) > r.rating_count ||
    (r.rating_count === 0 && r.estimated_minutes !== 0) ||
    (r.rating_count === 0) !== (r.average_rating === null)
  )
    return;
  return {
    year,
    collection_id: collection,
    partial: r.partial,
    rating_count: r.rating_count,
    film_count: r.film_count,
    rated_round_count: r.rated_round_count,
    estimated_minutes: r.estimated_minutes,
    average_rating: r.average_rating,
    months: months as Retrospective['months'],
    top_films: films as Retrospective['top_films'],
  };
}
