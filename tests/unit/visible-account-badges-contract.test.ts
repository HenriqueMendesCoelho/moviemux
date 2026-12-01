import { describe, expect, it } from 'vitest';
import {
  readBadgeProjection,
  badgeForVisibleName,
} from '../../src/modules/progression/utils/badgeProjection';
import { reviewPage } from '../../src/modules/ranking/utils/collectionRoundReviewsContract';
import { libraryDetail } from '../../src/modules/ranking/utils/collectionLibraryContract';
import { memberRosterPage } from '../../src/modules/ranking/utils/memberRosterContract';
import { tvOperation, tvResponse } from '../../src/server/utils/tv-contract';
const id = '11111111-1111-4111-8111-111111111111';
const entry = '22222222-2222-4222-8222-222222222222';
const round = '33333333-3333-4333-8333-333333333333';
const badge = { highest_level_badge: 90, legacy_badge: true };
const row = {
  public_code: id,
  display_name: 'Synthetic',
  deleted: false,
  own: false,
  score: 0,
  created_at: '2026-11-29T00:00:00Z',
  updated_at: null,
  progression_badge: badge,
};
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
  round_count: 1,
};
const detail = {
  film,
  description: null,
  director: null,
  imdb_id: null,
  portuguese_url_trailer: null,
  english_url_trailer: null,
  genres: [],
  repeat_rounds_enabled: false,
  latest_round: null,
  added_by_display_name: 'Synthetic',
  added_by_deleted: false,
  added_by_progression_badge: badge,
};
describe('minimal visible identity achievements', () => {
  it('recognizes only known milestones and explicit booleans; never leaks exact peer XP or level', () => {
    expect(readBadgeProjection(badge)).toEqual(badge);
    expect(readBadgeProjection({ highest_level_badge: null, legacy_badge: true })).toEqual({
      highest_level_badge: null,
      legacy_badge: true,
    });
    for (const invalid of [
      undefined,
      null,
      [],
      {},
      { ...badge, total_xp: '100' },
      { ...badge, level: 93 },
      { ...badge, highest_level_badge: 91 },
      { ...badge, legacy_badge: 'true' },
    ])
      expect(readBadgeProjection(invalid)).toBeUndefined();
    for (const hidden of [undefined, null, '', '   ', 'name@example.test', 'bad\nname'])
      expect(badgeForVisibleName(badge, hidden)).toBeUndefined();
    expect(badgeForVisibleName(badge, 'Synthetic', true)).toBeUndefined();
  });
  it('projects only revealed live named film reviewers; hidden list rejects even valid badge', () => {
    const page = (item: unknown, revealed = true) =>
      reviewPage({ round_id: round, revealed, items: [item], total: 1 }, round);
    expect(page(row).items[0]?.progression_badge).toEqual(badge);
    expect(page({ ...row, deleted: true }).items[0]).not.toHaveProperty('progression_badge');
    expect(page({ ...row, display_name: null }).items[0]).not.toHaveProperty('progression_badge');
    expect(
      page({ ...row, progression_badge: { ...badge, account_id: id } }).items[0],
    ).not.toHaveProperty('progression_badge');
    expect(() => page(row, false)).toThrow();
  });
  it('keeps film author badge separate from canonical movie metadata and suppresses redacted author', () => {
    expect(libraryDetail(detail, entry).added_by_progression_badge).toEqual(badge);
    expect(libraryDetail({ ...detail, added_by_deleted: true }, entry)).not.toHaveProperty(
      'added_by_progression_badge',
    );
    expect(libraryDetail({ ...detail, added_by_display_name: null }, entry)).not.toHaveProperty(
      'added_by_progression_badge',
    );
  });
  it('roster allows just optional badge and preserves strict unknown root row rejection', () => {
    const member = {
      membership_id: id,
      display_name: 'Synthetic',
      capabilities: ['READ'],
      progression_badge: badge,
    };
    const page = (item: unknown) =>
      memberRosterPage({ items: [item], next_cursor: null }, { limit: 20 });
    expect(page(member)?.items[0]?.progression_badge).toEqual(badge);
    expect(page({ ...member, display_name: 'name@example.test' })?.items[0]).not.toHaveProperty(
      'progression_badge',
    );
    expect(
      page({ ...member, progression_badge: { ...badge, extra: true } })?.items[0],
    ).not.toHaveProperty('progression_badge');
    expect(page({ ...member, account_id: id })).toBeUndefined();
  });
  it('TV hidden response strips malicious badges; revealed names carry only validated achievements', () => {
    const op = tvOperation(
      `/tv/collections/${id}/entries/${entry}/episodes/${round}/reviews`,
      'GET',
    )!;
    const data = { display_name: 'Synthetic', score: 0, progression_badge: badge };
    expect(tvResponse(op, 200, { revealed: false, reviews: [data] })).toEqual({
      revealed: false,
      reviews: [],
    });
    expect(tvResponse(op, 200, { revealed: true, reviews: [data] })).toEqual({
      revealed: true,
      reviews: [data],
    });
    expect(
      tvResponse(op, 200, {
        revealed: true,
        reviews: [{ ...data, progression_badge: { ...badge, xp: '8' } }],
      }),
    ).toEqual({ revealed: true, reviews: [{ display_name: 'Synthetic', score: 0 }] });
  });
});

describe('scoped account avatar photos', () => {
  const avatar = '/avatars/75000000-0000-4000-8000-000000000001';
  const invalid = 'https://external.example/photo.jpg';
  it('retains only valid visible film review and creator media paths', () => {
    const page = (item: unknown) =>
      reviewPage({ round_id: round, revealed: true, items: [item], total: 1 }, round).items[0];
    expect(page({ ...row, avatar_url: avatar })?.avatar_url).toBe(avatar);
    for (const item of [
      { ...row, avatar_url: null },
      { ...row, avatar_url: invalid },
      { ...row, avatar_url: avatar, deleted: true },
      { ...row, avatar_url: avatar, display_name: null },
    ])
      expect(page(item)).not.toHaveProperty('avatar_url');
    expect(
      libraryDetail({ ...detail, added_by_avatar_url: avatar }, entry).added_by_avatar_url,
    ).toBe(avatar);
    expect(
      libraryDetail({ ...detail, added_by_avatar_url: avatar, added_by_deleted: true }, entry),
    ).not.toHaveProperty('added_by_avatar_url');
    expect(libraryDetail({ ...detail, added_by_avatar_url: invalid }, entry)).not.toHaveProperty(
      'added_by_avatar_url',
    );
  });
  it('accepts an optional avatar in strict roster with or without badge, rejects unrelated fields', () => {
    const member = { membership_id: id, display_name: 'Synthetic', capabilities: ['READ'] };
    const page = (item: unknown) =>
      memberRosterPage({ items: [item], next_cursor: null }, { limit: 20 });
    expect(
      page({ ...member, avatar_url: avatar, progression_badge: badge })?.items[0]?.avatar_url,
    ).toBe(avatar);
    expect(page({ ...member, avatar_url: avatar })?.items[0]?.avatar_url).toBe(avatar);
    expect(
      page({ ...member, avatar_url: avatar, display_name: null })?.items[0],
    ).not.toHaveProperty('avatar_url');
    expect(page({ ...member, avatar_url: invalid })?.items[0]).not.toHaveProperty('avatar_url');
    expect(page({ ...member, avatar_url: avatar, account_id: id })).toBeUndefined();
  });
  it('never forwards hidden TV peer avatars; revealed rows keep safe paths only', () => {
    const op = tvOperation(
      `/tv/collections/${id}/entries/${entry}/episodes/${round}/reviews`,
      'GET',
    )!;
    const data = { display_name: 'Synthetic', score: 0, avatar_url: avatar };
    expect(tvResponse(op, 200, { revealed: false, reviews: [data] })).toEqual({
      revealed: false,
      reviews: [],
    });
    expect(tvResponse(op, 200, { revealed: true, reviews: [data] })).toEqual({
      revealed: true,
      reviews: [data],
    });
    expect(
      tvResponse(op, 200, { revealed: true, reviews: [{ ...data, avatar_url: invalid }] }),
    ).toEqual({ revealed: true, reviews: [{ display_name: 'Synthetic', score: 0 }] });
  });
});
