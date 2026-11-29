import { expect, test } from 'vitest';
import { collectionStatistics } from '../../src/modules/ranking/utils/collectionStatisticsContract';
const data = {
  total_movies: 2,
  total_runtime: 220,
  average_runtime: 110,
  average_rating: 0,
  rating_count: 1,
  movies_by_genre: [{ genre_id: 1, name: 'Drama', tmdb_id: 18, count: 2 }],
  movies_by_month: ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'].map(
    (month) => ({ month, count: 0 }),
  ),
  personal: {
    rating_count: 1,
    average_rating: 0,
    average_runtime: 110,
    movies_added: 1,
    total_runtime: 110,
    rated_movies: 1,
  },
};
test('preserves zero versus null and revalidates its projected form', () => {
  const projected = collectionStatistics(data);
  expect(projected.averageRating).toBe(0);
  expect(projected.personal.averageRating).toBe(0);
  expect(collectionStatistics(projected)).toEqual(projected);
  expect(collectionStatistics({ ...data, average_rating: null }).averageRating).toBeNull();
});
test('requires six valid distinct months and valid aggregates', () => {
  expect(() => collectionStatistics({ ...data, movies_by_month: [] })).toThrow();
  expect(collectionStatistics({ ...data, average_rating: 11 }).averageRating).toBe(11);
  expect(collectionStatistics({ ...data, average_rating: -3 }).averageRating).toBe(-3);
  expect(() => collectionStatistics({ ...data, average_rating: '11' })).toThrow();
  expect(() => collectionStatistics({ ...data, total_movies: -1 })).toThrow();
});
