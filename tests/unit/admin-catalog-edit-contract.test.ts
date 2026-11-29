import { expect, test } from 'vitest';
import {
  catalogEditDetail,
  catalogEditInput,
  catalogTextFields,
} from '../../src/modules/ranking/utils/adminCatalogEditContract';
const movie = '11111111-1111-4111-8111-111111111111';
const input = {
  ...Object.fromEntries(catalogTextFields.map((key) => [key, null])),
  original_title: 'Movie',
  runtime: 100,
  genres: [1],
};
test('isolates editable metadata from rating/account fields and preserves canonical tmdb id', () => {
  expect(catalogEditInput(input)).toEqual(input);
  expect(() => catalogEditInput({ ...input, show_notes: true })).toThrow();
  expect(() => catalogEditInput({ ...input, tmdb_id: 123 })).toThrow();
  const result = catalogEditDetail(
    {
      ...input,
      id: movie,
      tmdb_id: 123,
      genres: [{ id: 1, name: 'Drama', tmdb_id: 18 }],
      notes: [8],
    },
    movie,
  );
  expect(result).not.toHaveProperty('notes');
  expect(result.tmdb_id).toBe(123);
});
