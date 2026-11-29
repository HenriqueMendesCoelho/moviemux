export type CatalogTextField = (typeof catalogTextFields)[number];
export const catalogTextFields = [
  'portuguese_title',
  'english_title',
  'original_title',
  'director',
  'url_image',
  'portuguese_url_trailer',
  'english_url_trailer',
  'description',
  'release_date',
  'imdb_id',
] as const;
export type CatalogEditInput = Record<CatalogTextField, string | null> & {
  runtime: number | null;
  genres: number[];
};
export type CatalogEditDetail = Omit<CatalogEditInput, 'genres'> & {
  id: string;
  tmdb_id: number | null;
  genres: { id: number; name: string; tmdb_id: number | null }[];
};
const id = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const natural = (x: unknown): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
function record(value: unknown) {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid catalog metadata');
  return value as Record<string, unknown>;
}
function fields(source: Record<string, unknown>) {
  const result: Partial<Record<CatalogTextField, string | null>> = {};
  for (const field of catalogTextFields) {
    const value = source[field];
    if (value !== null && typeof value !== 'string') throw new Error('Invalid catalog field');
    result[field] = value as string | null;
  }
  return result as Record<CatalogTextField, string | null>;
}
export function catalogEditDetail(value: unknown, movie: string): CatalogEditDetail {
  const v = record(value);
  if (
    typeof v.id !== 'string' ||
    !id.test(v.id) ||
    v.id.toLowerCase() !== movie.toLowerCase() ||
    !(v.tmdb_id === null || natural(v.tmdb_id)) ||
    !(v.runtime === null || natural(v.runtime)) ||
    !Array.isArray(v.genres) ||
    v.genres.length > 100
  )
    throw new Error('Invalid catalog detail');
  const genres = v.genres.map((item) => {
    const g = record(item);
    if (!natural(g.id) || typeof g.name !== 'string' || !(g.tmdb_id === null || natural(g.tmdb_id)))
      throw new Error('Invalid catalog genre');
    return { id: g.id, name: g.name, tmdb_id: g.tmdb_id };
  });
  return { ...fields(v), id: v.id, tmdb_id: v.tmdb_id, runtime: v.runtime, genres };
}
export function catalogEditInput(value: unknown): CatalogEditInput {
  const v = record(value);
  if (
    Object.keys(v).some((k) => ![...catalogTextFields, 'runtime', 'genres'].includes(k)) ||
    !(v.runtime === null || (natural(v.runtime) && v.runtime > 0 && v.runtime <= 999)) ||
    !Array.isArray(v.genres) ||
    v.genres.length > 32 ||
    !v.genres.every((g) => natural(g) && g > 0) ||
    new Set(v.genres).size !== v.genres.length
  )
    throw new Error('Invalid catalog edit');
  const texts = fields(v);
  if (
    ![texts.original_title, texts.portuguese_title, texts.english_title].some((title) =>
      title?.trim(),
    )
  )
    throw new Error('Missing title');
  for (const [key, text] of Object.entries(texts)) {
    if (text && text.length > (key === 'description' ? 4000 : key === 'url_image' ? 1000 : 150))
      throw new Error('Metadata too long');
  }
  return { ...texts, runtime: v.runtime, genres: v.genres as number[] };
}
