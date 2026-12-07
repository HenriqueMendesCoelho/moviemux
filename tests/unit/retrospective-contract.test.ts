import { describe, expect, it } from 'vitest';
import { readRetrospective } from '../../src/modules/retrospective/contract';
const blank = {
  year: 2026,
  collection_id: null,
  partial: true,
  rating_count: 0,
  film_count: 0,
  rated_round_count: 0,
  estimated_minutes: 0,
  average_rating: null,
  months: Array.from({ length: 12 }, (_, i) => ({ month: i + 1, count: 0 })),
  top_films: [],
};
describe('retrospective response', () => {
  it('accepts truthful empty personal data', () =>
    expect(readRetrospective(blank, 2026, null)).toEqual(blank));
  it('rejects stale scope and year', () => {
    expect(readRetrospective(blank, 2025, null)).toBeUndefined();
    expect(readRetrospective(blank, 2026, '01234567-0123-0123-0123-012345678901')).toBeUndefined();
  });
  it('rejects hidden fields', () =>
    expect(readRetrospective({ ...blank, private_scores: [5] }, 2026, null)).toBeUndefined());
  it('rejects inconsistent count', () =>
    expect(readRetrospective({ ...blank, rating_count: 1 }, 2026, null)).toBeUndefined());
  it('rejects inaccurate month buckets', () =>
    expect(
      readRetrospective({ ...blank, months: blank.months.slice(1) }, 2026, null),
    ).toBeUndefined());
});
