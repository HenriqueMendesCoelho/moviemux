import { test, expect, vi, beforeEach } from 'vitest';
const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('~/core/http', () => ({ default: mocks }));
import {
  readIntersectionPage,
  readIntersectionReceipt,
  validIntersectionSelection,
} from '~/modules/movie-watchlist/utils/watchlistIntersection';
import Service from '~/modules/movie-watchlist/services/WatchlistIntersectionService';
const a = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  b = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
beforeEach(() => vi.resetAllMocks());
test('reads exact ordered positive identifiers and cursor', () => {
  expect(
    readIntersectionPage({ items: [{ tmdb_id: 7 }, { tmdb_id: 9 }], next_cursor: 9 }, 6),
  ).toEqual({ items: [{ tmdb_id: 7 }, { tmdb_id: 9 }], next_cursor: 9 });
  expect(readIntersectionPage({ items: [], next_cursor: null })).toEqual({
    items: [],
    next_cursor: null,
  });
  expect(() =>
    readIntersectionPage({ items: [{ tmdb_id: 7 }, { tmdb_id: 7 }], next_cursor: null }),
  ).toThrow();
  expect(() => readIntersectionPage({ items: [{ tmdb_id: 8 }], next_cursor: 9 })).toThrow();
  expect(() =>
    readIntersectionPage({ items: [{ tmdb_id: 8, title: 'extra' }], next_cursor: null }),
  ).toThrow();
});
test('requires exact finite bounded unique selected set and matching receipt', () => {
  for (const ids of [[], [0], [1, 1], [2147483648], Array.from({ length: 101 }, (_, i) => i + 1)])
    expect(validIntersectionSelection(ids)).toBe(false);
  expect(validIntersectionSelection([1, 2])).toBe(true);
  expect(readIntersectionReceipt({ removed_tmdb_ids: [2, 1], removed_count: 2 }, [1, 2])).toEqual({
    removed_tmdb_ids: [2, 1],
    removed_count: 2,
  });
  expect(() =>
    readIntersectionReceipt({ removed_tmdb_ids: [1], removed_count: 1 }, [1, 2]),
  ).toThrow();
});
test('service submits only exact scoped selection and verifies success', async () => {
  mocks.get.mockResolvedValue({
    status: 200,
    data: { items: [{ tmdb_id: 9 }], next_cursor: null },
  });
  await Service.list(a, b, 8);
  expect(mocks.get).toHaveBeenCalledWith(`/movies/collections/${a}/watchlists/${b}/intersection`, {
    params: { limit: 50, after: 8 },
  });
  mocks.post.mockResolvedValue({ status: 200, data: { removed_tmdb_ids: [9], removed_count: 1 } });
  await expect(Service.remove(a, b, [9])).resolves.toEqual({
    removed_tmdb_ids: [9],
    removed_count: 1,
  });
  expect(mocks.post).toHaveBeenCalledWith(
    `/movies/collections/${a}/watchlists/${b}/intersection/remove`,
    { tmdb_ids: [9] },
  );
  await expect(Service.remove(a, b, [9, 9])).rejects.toThrow();
  await expect(Service.remove(a, b, [8])).rejects.toThrow();
});
