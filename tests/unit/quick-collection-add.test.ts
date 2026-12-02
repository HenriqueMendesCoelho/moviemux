import { beforeEach, expect, test, vi } from 'vitest';
import {
  attachQuickFilm,
  exactCatalogFilm,
  eligibleCollection,
  mayRate,
  quickCollections,
  readQuickRating,
  submitQuickRating,
} from '../../src/modules/ranking/services/QuickCollectionAddService';
import type { RankingSummary } from '../../src/modules/ranking/services/RankingService';
const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  summary: vi.fn(),
  search: vi.fn(),
  catalogAdd: vi.fn(),
  tmdbAdd: vi.fn(),
  rounds: vi.fn(),
  own: vi.fn(),
  rate: vi.fn(),
}));
vi.mock('../../src/modules/ranking/services/RankingService', async (original) => ({
  ...(await original<object>()),
  default: { list: mocks.list },
}));
vi.mock('../../src/modules/ranking/services/RankingCatalogService', () => ({
  default: { summary: mocks.summary, rounds: mocks.rounds },
}));
vi.mock('../../src/modules/ranking/services/RankingCatalogPickerService', async (original) => ({
  ...(await original<object>()),
  default: { search: mocks.search, add: mocks.catalogAdd },
}));
vi.mock('../../src/modules/ranking/services/RankingTmdbPickerService', () => ({
  default: { add: mocks.tmdbAdd },
}));
vi.mock('../../src/modules/ranking/services/CollectionRoundReviewsService', () => ({
  default: { own: mocks.own },
}));
vi.mock('../../src/modules/ranking/services/RankingOwnRatingService', async (original) => ({
  ...(await original<object>()),
  default: mocks.rate,
}));
const rank = '11111111-1111-4111-8111-111111111111',
  entry = '22222222-2222-4222-8222-222222222222',
  round = '33333333-3333-4333-8333-333333333333',
  movie = '44444444-4444-4444-8444-444444444444';
const film = { tmdbId: 100, title: 'Selected Film' };
const collection: RankingSummary = {
  ranking_id: rank,
  name: 'Cinema',
  visibility: 'PRIVATE',
  admission: 'INVITATION',
  capabilities: ['READ', 'ADD_ENTRY', 'RATE_OWN'],
  archived: false,
};
const match = {
  tmdb_id: 100,
  movie_id: movie,
  title: 'Selected Film',
  already_added: false,
  entry_id: null,
};
const receipt = { entryId: entry, disposition: 'new' };
const signal = () => new AbortController().signal;
beforeEach(() => {
  vi.clearAllMocks();
  mocks.summary.mockResolvedValue(collection);
  mocks.search.mockResolvedValue({ items: [match], page: 1, has_more: false });
  mocks.catalogAdd.mockResolvedValue(receipt);
  mocks.tmdbAdd.mockResolvedValue(receipt);
  mocks.rounds.mockResolvedValue({
    items: [{ round_id: round, number: 1, revealed: false }],
    next_cursor: null,
  });
  mocks.own.mockResolvedValue({ round_id: round, present: false, score: null });
  mocks.rate.mockResolvedValue({ round_id: round, score: 0 });
});
test('eligible collection pages exclude archived or read-only, rate permission independent', async () => {
  const noRating = { ...collection, ranking_id: entry, capabilities: ['READ', 'ADD_ENTRY'] };
  mocks.list
    .mockResolvedValueOnce({
      items: [collection, { ...collection, ranking_id: round, archived: true }],
      next_cursor: entry,
    })
    .mockResolvedValueOnce({
      items: [noRating, { ...collection, ranking_id: movie, capabilities: ['READ'] }],
      next_cursor: null,
    });
  expect(await quickCollections(signal())).toEqual([collection, noRating]);
  expect(eligibleCollection(noRating)).toBe(true);
  expect(mayRate(noRating)).toBe(false);
  expect(mocks.list).toHaveBeenCalledTimes(2);
});
test('choose exact TMDB identity not matching title and preserve optional note', async () => {
  mocks.search.mockResolvedValue({
    items: [{ ...match, tmdb_id: 999, movie_id: entry }, match],
    has_more: false,
  });
  expect(await attachQuickFilm(rank, film, '  Cinema  ', 'pt-BR', true, signal(), true)).toEqual(
    receipt,
  );
  expect(mocks.catalogAdd).toHaveBeenCalledExactlyOnceWith(rank, movie, 'Cinema');
  expect(mocks.tmdbAdd).not.toHaveBeenCalled();
});
test('existing match returns verified existing without attach or rating', async () => {
  mocks.search.mockResolvedValue({
    items: [{ ...match, already_added: true, entry_id: entry }],
    has_more: false,
  });
  expect(await attachQuickFilm(rank, film, 'new note', 'pt-BR', true, signal(), true)).toEqual({
    entryId: entry,
    disposition: 'existing',
  });
  expect(mocks.catalogAdd).not.toHaveBeenCalled();
  expect(mocks.tmdbAdd).not.toHaveBeenCalled();
  expect(mocks.rate).not.toHaveBeenCalled();
});
test('provider fallback requires explicit gate; no match or stale permission never writes local wrong movie', async () => {
  mocks.search.mockResolvedValue({ items: [{ ...match, tmdb_id: 999 }], has_more: false });
  await expect(attachQuickFilm(rank, film, '', 'pt-BR', false, signal())).rejects.toMatchObject({
    kind: 'provider',
  });
  expect(mocks.catalogAdd).not.toHaveBeenCalled();
  expect(mocks.tmdbAdd).not.toHaveBeenCalled();
  expect(await attachQuickFilm(rank, film, '', 'pt-BR', true, signal())).toEqual(receipt);
  expect(mocks.tmdbAdd).toHaveBeenCalledExactlyOnceWith(rank, 100, true, null);
  mocks.summary.mockResolvedValue({ ...collection, capabilities: ['READ'] });
  await expect(attachQuickFilm(rank, film, '', 'pt-BR', true, signal())).rejects.toMatchObject({
    kind: 'permission',
  });
});
test('exact first round zero create only; existing own value never overwritten', async () => {
  expect(await submitQuickRating(rank, entry, 0, signal())).toBe('confirmed');
  expect(mocks.rate).toHaveBeenCalledExactlyOnceWith(rank, round, 'create', 0);
  mocks.own.mockResolvedValue({ round_id: round, present: true, score: 9 });
  expect(await submitQuickRating(rank, entry, 0, signal())).toBe('occupied');
  expect(mocks.rate).toHaveBeenCalledTimes(1);
  mocks.own.mockResolvedValue({ round_id: round, present: true, score: 0 });
  expect((await readQuickRating(rank, entry, 0, signal())).status).toBe('confirmed');
  expect(mocks.rate).toHaveBeenCalledTimes(1);
});
test('failed score submission allows authoritative read, not implicit retry or attach', async () => {
  mocks.rate.mockRejectedValueOnce(new Error('uncertain'));
  await expect(submitQuickRating(rank, entry, 0, signal())).rejects.toThrow('uncertain');
  expect((await readQuickRating(rank, entry, 0, signal())).status).toBe('absent');
  expect(mocks.rate).toHaveBeenCalledTimes(1);
  expect(mocks.catalogAdd).not.toHaveBeenCalled();
  expect(await submitQuickRating(rank, entry, 0, signal())).toBe('confirmed');
  expect(mocks.rate).toHaveBeenCalledTimes(2);
});
test('no score write on revealed or missing exact first round and no author permission', async () => {
  mocks.rounds.mockResolvedValue({ items: [{ round_id: round, number: 1, revealed: true }] });
  await expect(submitQuickRating(rank, entry, 0, signal())).rejects.toMatchObject({
    kind: 'rating',
  });
  mocks.rounds.mockResolvedValue({ items: [{ round_id: round, number: 2, revealed: false }] });
  await expect(submitQuickRating(rank, entry, 0, signal())).rejects.toMatchObject({
    kind: 'rating',
  });
  mocks.summary.mockResolvedValue({ ...collection, capabilities: ['READ', 'ADD_ENTRY'] });
  await expect(submitQuickRating(rank, entry, 0, signal())).rejects.toMatchObject({
    kind: 'rating',
  });
  expect(mocks.rate).not.toHaveBeenCalled();
});
test('unknown canonical own lookup cannot attach by title alone', async () => {
  mocks.search.mockResolvedValue({ items: [{ ...match, tmdb_id: null }], has_more: false });
  expect(await exactCatalogFilm(rank, film, 'pt-BR')).toBeUndefined();
});

test('recoverable deleted rating cannot silently be replaced by quick add retry', async () => {
  mocks.own.mockResolvedValue({
    round_id: round,
    present: false,
    score: null,
    recoverableUntil: '2026-12-02T22:00:00Z',
  });
  await expect(submitQuickRating(rank, entry, 0, signal())).rejects.toMatchObject({
    kind: 'rating',
  });
  expect(mocks.rate).not.toHaveBeenCalled();
});

test('retry compares comment and score, never overwrites an existing written evaluation', async () => {
  expect(await submitQuickRating(rank, entry, 8, signal(), '  Great film  ')).toBe('confirmed');
  expect(mocks.rate).toHaveBeenCalledExactlyOnceWith(rank, round, 'create', 8, '  Great film  ');
  mocks.own.mockResolvedValue({
    round_id: round,
    present: true,
    score: 8,
    comment: 'Different text',
  });
  expect(await submitQuickRating(rank, entry, 8, signal(), 'Great film')).toBe('occupied');
  mocks.own.mockResolvedValue({ round_id: round, present: true, score: 8, comment: 'Great film' });
  expect((await readQuickRating(rank, entry, 8, signal(), 'Great film')).status).toBe('confirmed');
  expect(mocks.rate).toHaveBeenCalledTimes(1);
});
