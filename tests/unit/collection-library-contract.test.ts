import { expect, test } from 'vitest';
import {
  libraryPage,
  libraryDetail,
} from '../../src/modules/ranking/utils/collectionLibraryContract';
import { reviewPage } from '../../src/modules/ranking/utils/collectionRoundReviewsContract';
import { allowedApiPath, assertRankingReadQuery } from '../../src/server/utils/upstream';
const id = '11111111-1111-4111-8111-111111111111',
  entry = '22222222-2222-4222-8222-222222222222',
  round = '33333333-3333-4333-8333-333333333333';
const base = `/movies/collections/${id}`;
const film = {
  entry_id: entry,
  movie_id: id,
  tmdb_id: 123,
  original_title: 'Original',
  english_title: 'Film',
  portuguese_title: 'Filme',
  url_image: null,
  release_date: '2025-05-01',
  runtime: 110,
  created_at: '2026-11-29T00:00:00Z',
  rating_total: '8',
  rating_votes: '1',
  partial: true,
  round_count: 2,
};
test('library path requires exact query shape and a matching entry projection; extra private fields discarded', () => {
  const path = base + '/library';
  expect(allowedApiPath(path, 'GET')).toBe(true);
  expect(allowedApiPath(path, 'PUT')).toBe(false);
  expect(() =>
    assertRankingReadQuery(
      path,
      'GET',
      new URLSearchParams('sort=RATING_DESC&genres=1,2&page=2&size=30&language=en&title=Film'),
    ),
  ).not.toThrow();
  expect(() => assertRankingReadQuery(path, 'GET', new URLSearchParams('page=1&page=2'))).toThrow();
  expect(() => assertRankingReadQuery(path, 'GET', new URLSearchParams('owner=1'))).toThrow();
  expect(() =>
    assertRankingReadQuery(path + '/' + entry, 'GET', new URLSearchParams('page=1')),
  ).toThrow();
  expect(
    libraryPage({ items: [{ ...film, hidden_rating: 10 }], total: 1, genres: [] }).items[0],
  ).toEqual(film);
  expect(() =>
    libraryDetail(
      {
        film,
        description: null,
        director: null,
        imdb_id: null,
        portuguese_url_trailer: null,
        english_url_trailer: null,
        genres: [],
      },
      round,
    ),
  ).toThrow();
});
test('concealed round response never permits a roster or score', () => {
  const row = {
    public_code: id,
    display_name: 'Synthetic Person',
    deleted: false,
    own: false,
    score: 8,
    created_at: '2026-11-29T00:00:00Z',
    updated_at: null,
  };
  const path = `${base}/entries/${entry}/rounds/${round}/reviews`;
  expect(allowedApiPath(path, 'GET')).toBe(true);
  expect(() =>
    assertRankingReadQuery(path, 'GET', new URLSearchParams('page=1&size=10&sort=SCORE_DESC')),
  ).not.toThrow();
  expect(() => assertRankingReadQuery(path, 'GET', new URLSearchParams('user_id=1'))).toThrow();
  expect(() =>
    reviewPage({ round_id: round, revealed: false, items: [row], total: 1 }, round),
  ).toThrow();
  expect(
    reviewPage({ round_id: round, revealed: false, items: [], total: 0 }, round).items,
  ).toEqual([]);
  expect(
    reviewPage(
      { round_id: round, revealed: true, items: [{ ...row, account_id: id }], total: 1 },
      round,
    ).items,
  ).toEqual([row]);
});
