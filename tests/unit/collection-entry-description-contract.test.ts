import { expect, test, vi } from 'vitest';
import {
  libraryDetail,
  libraryPage,
  entryDescriptionReceipt,
} from '../../src/modules/ranking/utils/collectionLibraryContract';
import service from '../../src/modules/ranking/services/CollectionLibraryService';
const http = vi.hoisted(() => ({ put: vi.fn() }));
vi.mock('~/core/http', () => ({ default: http }));
const collection = '11111111-1111-4111-8111-111111111111';
const entry = '22222222-2222-4222-8222-222222222222';
const film = {
  entry_id: entry,
  movie_id: collection,
  tmdb_id: 123,
  original_title: 'Original',
  english_title: 'Film',
  portuguese_title: 'Filme',
  url_image: null,
  release_date: null,
  runtime: null,
  created_at: '2026-11-29T00:00:00Z',
  rating_total: '0',
  rating_votes: '0',
  partial: false,
  round_count: 1,
};
const detail = {
  film,
  description: 'Canonical synopsis',
  director: null,
  imdb_id: null,
  portuguese_url_trailer: null,
  english_url_trailer: null,
  genres: [],
  latest_round: null,
  repeat_rounds_enabled: false,
};
test('scoped note is additive and unrelated to canonical synopsis, cards, and legacy data', () => {
  expect(libraryDetail(detail, entry)).not.toHaveProperty('can_edit_entry_description');
  const modern = {
    ...detail,
    entry_description: 'A note\nSecond line',
    can_edit_entry_description: true,
  };
  expect(libraryDetail(modern, entry)).toMatchObject({
    description: 'Canonical synopsis',
    entry_description: 'A note\nSecond line',
    can_edit_entry_description: true,
  });
  expect(
    libraryPage({ items: [{ ...film, entry_description: 'note' }], total: 1, genres: [] }).items[0],
  ).not.toHaveProperty('entry_description');
  expect(libraryDetail({ ...detail, can_edit_entry_description: true }, entry)).not.toHaveProperty(
    'can_edit_entry_description',
  );
  expect(libraryDetail({ ...modern, entry_description: 42 }, entry)).not.toHaveProperty(
    'can_edit_entry_description',
  );
  expect(
    libraryDetail({ ...modern, can_edit_entry_description: 'true' }, entry),
  ).not.toHaveProperty('can_edit_entry_description');
});
test('explicit scoped update validates request and requires matching confirmation', async () => {
  http.put.mockReset();
  http.put.mockResolvedValue({ data: { entry_description: 'line\nline' } });
  const signal = new AbortController().signal;
  await expect(
    service.saveEntryDescription(collection, entry, ' line\nline ', signal),
  ).resolves.toBe('line\nline');
  expect(http.put).toHaveBeenCalledWith(
    `/movies/collections/${collection}/entries/${entry}/description`,
    { entry_description: 'line\nline' },
    { signal },
  );
  http.put.mockResolvedValue({ data: { entry_description: null } });
  await expect(service.saveEntryDescription(collection, entry, '   ')).resolves.toBeNull();
  expect(http.put.mock.lastCall?.[1]).toEqual({ entry_description: null });
  await expect(service.saveEntryDescription(collection, entry, 'different')).rejects.toThrow();
  await expect(service.saveEntryDescription(collection, entry, '😀'.repeat(501))).rejects.toThrow();
  await expect(service.saveEntryDescription('invalid', entry, 'note')).rejects.toThrow();
  expect(http.put).toHaveBeenCalledTimes(3);
  expect(() => entryDescriptionReceipt({})).toThrow();
  expect(() => entryDescriptionReceipt({ entry_description: false })).toThrow();
});
