export interface CollectionStatistics {
  totalMovies: number;
  totalRuntime: number;
  averageRuntime: number | null;
  averageRating: number | null;
  ratingCount: number;
  moviesByGenre: { genreId: number; name: string; tmdbId: number | null; count: number }[];
  moviesByMonth: { month: string; count: number }[];
  personal: {
    ratingCount: number;
    averageRating: number | null;
    averageRuntime: number | null;
    moviesAdded: number;
    totalRuntime: number;
    ratedMovies: number;
  };
}
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid statistics');
  return value as Record<string, unknown>;
}
function count(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw new Error('Invalid statistics count');
  return value;
}
function average(value: unknown, preserveHistorical = false): number | null {
  if (value === null) return null;
  if (typeof value !== 'number' || !Number.isFinite(value) || (!preserveHistorical && value < 0))
    throw new Error('Invalid statistics average');
  return value;
}
export function collectionStatistics(value: unknown): CollectionStatistics {
  const normalize = (value: unknown) => {
    const source = record(value);
    return Object.fromEntries(
      Object.entries(source).map(([key, val]) => [
        key.replace(/_([a-z])/g, (_, char: string) => char.toUpperCase()),
        val,
      ]),
    );
  };
  const source = normalize(value);
  const personal = normalize(source.personal);
  if (
    !Array.isArray(source.moviesByGenre) ||
    !Array.isArray(source.moviesByMonth) ||
    source.moviesByMonth.length !== 6
  )
    throw new Error('Invalid statistics series');
  const moviesByGenre = source.moviesByGenre.map((item) => {
    const row = normalize(item);
    if (typeof row.name !== 'string' || !row.name.trim()) throw new Error('Invalid genre');
    return {
      genreId: count(row.genreId),
      name: row.name,
      tmdbId: row.tmdbId === null ? null : count(row.tmdbId),
      count: count(row.count),
    };
  });
  const moviesByMonth = source.moviesByMonth.map((item) => {
    const row = normalize(item);
    if (typeof row.month !== 'string' || !/^\d{4}-(?:0[1-9]|1[0-2])$/.test(row.month))
      throw new Error('Invalid month');
    return { month: row.month, count: count(row.count) };
  });
  if (new Set(moviesByMonth.map((row) => row.month)).size !== 6) throw new Error('Duplicate month');
  moviesByMonth.sort((a, b) => a.month.localeCompare(b.month));
  return {
    totalMovies: count(source.totalMovies),
    totalRuntime: count(source.totalRuntime),
    averageRuntime: average(source.averageRuntime),
    averageRating: average(source.averageRating, true),
    ratingCount: count(source.ratingCount),
    moviesByGenre,
    moviesByMonth,
    personal: {
      ratingCount: count(personal.ratingCount),
      averageRating: average(personal.averageRating, true),
      averageRuntime: average(personal.averageRuntime),
      moviesAdded: count(personal.moviesAdded),
      totalRuntime: count(personal.totalRuntime),
      ratedMovies: count(personal.ratedMovies),
    },
  };
}
