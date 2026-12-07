import { describe, expect, test } from 'vitest';
import {
  participationPage,
  reviewPage,
} from '../../src/modules/ranking/utils/collectionRoundReviewsContract';

const round = '11111111-1111-4111-8111-111111111111';
const row = {
  public_code: '22222222-2222-4222-8222-222222222222',
  display_name: 'Synthetic member',
  deleted: false,
  own: false,
};
const page = { round_id: round, revealed: false, items: [row], total: 1 };

describe('private rating participation projection', () => {
  test('uses only contextual name and status, preserving hidden reviews invariant', () => {
    expect(participationPage(page, round)).toEqual(page);
    expect(() => reviewPage(page, round)).toThrow();
  });
  test.each(['score', 'comment', 'created_at', 'updated_at', 'account_id'])(
    'rejects unexpected %s',
    (key) => {
      expect(() => participationPage({ ...page, items: [{ ...row, [key]: 7 }] }, round)).toThrow();
    },
  );
  test.each([true, null])('does not accept non-hidden participant rows: %s', (revealed) => {
    expect(() => participationPage({ ...page, revealed }, round)).toThrow();
    expect(participationPage({ ...page, revealed, items: [], total: 0 }, round).items).toEqual([]);
  });
  test('rejects cross-round, extra metadata, invalid name and duplicate identities', () => {
    expect(() => participationPage(page, row.public_code)).toThrow();
    expect(() => participationPage({ ...page, aggregate: 100 }, round)).toThrow();
    expect(() =>
      participationPage(
        { ...page, items: [{ ...row, display_name: 'mail@example.invalid' }] },
        round,
      ),
    ).toThrow();
    expect(() => participationPage({ ...page, items: [row, row], total: 2 }, round)).toThrow();
  });
});
