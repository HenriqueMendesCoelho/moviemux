import { describe, expect, it } from 'vitest';
import { tvOperation, tvBody, tvQuery, tvResponse } from '../../../server/utils/tv-contract';
const c = 'a1b2c3d4-1234-4321-abcd-123456789abc';
const e = 'abc12345-1234-4321-abcd-0123456789ab';
const p = 'abc12345-1111-4321-abcd-0123456789ab';
const episode = '/tv/collections/' + c + '/entries/' + e + '/episodes/' + p;
describe('private TV transport', () => {
  it('recognizes only typed routes and methods', () => {
    expect(tvOperation(episode + '/rating/me', 'PUT')?.op).toBe('rate');
    expect(tvOperation(episode, 'GET')?.ids).toEqual([c, e, p]);
    expect(tvOperation('/movies/collections/' + c, 'GET')).toBeNull();
    expect(tvOperation('/tv/collections/' + c + '/public', 'GET')).toBeNull();
  });
  it('preserves nullable optional TV metadata from the typed provider', () => {
    const item = {
      tmdb_id: 9100001,
      name: 'Fixture',
      original_name: null,
      poster_path: '/fixture.jpg',
      backdrop_path: null,
      first_air_date: null,
    };
    expect(
      tvResponse(tvOperation('/tv/catalog/search', 'GET')!, 200, {
        page: 1,
        total_pages: 1,
        items: [item],
      }),
    ).toEqual({ page: 1, total_pages: 1, items: [item] });
    expect(tvBody('add', '{"tmdb_id":9007199254740991}')).toBe('{"tmdb_id":9007199254740991}');
  });
  it('keeps zero distinct and accepts only the documented command', () => {
    expect(tvBody('rate', '{"score":0}')).toBe('{"score":0}');
    expect(() => tvBody('rate', '{"score":11}')).toThrow();
    expect(() => tvBody('rate', '{"score":0,"user":"other"}')).toThrow();
    expect(tvBody('reveal', '')).toBeUndefined();
    expect(() => tvBody('setAdmission', '{"admission":"OPEN","confirm":false}')).toThrow();
  });
  it('accepts typed search and validates query bounds', () => {
    expect(tvQuery('search', new URLSearchParams('query=Some+Series&language=en-US&page=2'))).toBe(
      'query=Some+Series&language=en-US&page=2',
    );
    expect(() => tvQuery('search', new URLSearchParams('query=x&page=501'))).toThrow();
    expect(() => tvQuery('entries', new URLSearchParams('limit=51'))).toThrow();
  });
  it('projects a hidden episode without peer data even if additional fields exist', () => {
    const result = tvResponse(tvOperation(episode, 'GET')!, 200, {
      episode_id: p,
      episode_number: 0,
      air_date: null,
      runtime: null,
      revealed: false,
      own_score: 0,
      can_reveal: true,
      review_count: null,
      total_score: null,
      average_rating: null,
    });
    expect(result).toEqual({
      episode_id: p,
      episode_number: 0,
      air_date: null,
      runtime: null,
      revealed: false,
      own_score: 0,
      can_reveal: true,
      review_count: null,
      total_score: null,
      average_rating: null,
    });
    expect(
      tvResponse(tvOperation(episode + '/reviews', 'GET')!, 200, { revealed: false, reviews: [] }),
    ).toEqual({ revealed: false, reviews: [] });
  });
  it('projects an authorized revealed response', () => {
    expect(
      tvResponse(tvOperation(episode + '/reviews', 'GET')!, 200, {
        revealed: true,
        reviews: [{ display_name: 'Viewer', score: 0 }],
      }),
    ).toEqual({ revealed: true, reviews: [{ display_name: 'Viewer', score: 0 }] });
    expect(
      tvResponse(tvOperation(episode + '/reveal', 'POST')!, 200, { episode_id: p, revealed: true }),
    ).toEqual({ episode_id: p, revealed: true });
  });
});

describe('independent series and season rating scopes', () => {
  const entry = '/tv/collections/' + c + '/entries/' + e;
  const season = entry + '/seasons/' + p;
  const hidden = {
    own_score: 0,
    revealed: false,
    can_reveal: true,
    review_count: 999,
    total_score: 9,
    average_rating: 9,
    reviews: [{ display_name: 'Hidden viewer', score: 9 }],
  };
  it('allows only typed scope routes and strict method/body pairs', () => {
    expect(tvOperation(entry + '/rating', 'GET')?.op).toBe('seriesRating');
    expect(tvOperation(entry + '/reviews', 'GET')?.op).toBe('reviews');
    expect(tvOperation(entry + '/rating/me', 'PUT')?.op).toBe('seriesRate');
    expect(tvOperation(entry + '/reveal', 'POST')?.op).toBe('seriesReveal');
    expect(tvOperation(season, 'GET')?.op).toBe('seasonRating');
    expect(tvOperation(season + '/reviews', 'GET')?.op).toBe('reviews');
    expect(tvOperation(season + '/rating/me', 'PUT')?.op).toBe('seasonRate');
    expect(tvOperation(season + '/reveal', 'POST')?.op).toBe('seasonReveal');
    for (const path of [entry + '/rating/me', season + '/rating/me', season + '/reveal'])
      expect(tvOperation(path, 'GET')).toBeNull();
    expect(tvOperation(entry + '/rating', 'PUT')).toBeNull();
    expect(tvOperation(season + '/rating', 'GET')).toBeNull();
    for (const op of ['seriesRate', 'seasonRate'] as const) {
      expect(tvBody(op, '{"score":0}')).toBe('{"score":0}');
      expect(() => tvBody(op, '{"score":11}')).toThrow();
      expect(() => tvBody(op, '{"score":2.5}')).toThrow();
      expect(() => tvBody(op, '{"score":0,"actor":"other"}')).toThrow();
      expect(() => tvQuery(op, new URLSearchParams('scope=other'))).toThrow();
    }
    for (const op of ['seriesReveal', 'seasonReveal'] as const) {
      expect(tvBody(op, '')).toBeUndefined();
      expect(() => tvBody(op, '{}')).toThrow();
    }
  });
  it('keeps hidden aggregates, identities and foreign scope data out of the projection', () => {
    const summary = {
      own_score: 0,
      revealed: false,
      can_reveal: true,
      review_count: null,
      total_score: null,
      average_rating: null,
    };
    expect(
      tvResponse(tvOperation(entry + '/rating', 'GET')!, 200, { ...hidden, entry_id: e }),
    ).toEqual({ entry_id: e, ...summary });
    expect(
      tvResponse(tvOperation(season, 'GET')!, 200, { ...hidden, season_id: p, season_number: 0 }),
    ).toEqual({ season_id: p, season_number: 0, ...summary });
    for (const path of [entry, season]) {
      expect(
        tvResponse(tvOperation(path + '/reviews', 'GET')!, 200, {
          revealed: false,
          reviews: hidden.reviews,
        }),
      ).toEqual({ revealed: false, reviews: [] });
    }
    expect(() =>
      tvResponse(tvOperation(entry + '/rating', 'GET')!, 200, { ...hidden, entry_id: p }),
    ).toThrow();
    expect(() =>
      tvResponse(tvOperation(season, 'GET')!, 200, { ...hidden, season_id: e, season_number: 0 }),
    ).toThrow();
  });
  it('validates revealed data, separate writes and exact response identities', () => {
    const revealed = {
      own_score: null,
      revealed: true,
      can_reveal: false,
      review_count: 0,
      total_score: 0,
      average_rating: null,
    };
    expect(
      tvResponse(tvOperation(entry + '/rating', 'GET')!, 200, { entry_id: e, ...revealed }),
    ).toEqual({ entry_id: e, ...revealed });
    expect(
      tvResponse(tvOperation(season, 'GET')!, 200, { season_id: p, season_number: 0, ...revealed }),
    ).toEqual({ season_id: p, season_number: 0, ...revealed });
    const review = {
      display_name: 'Viewer',
      score: 0,
      progression_badge: { highest_level_badge: 10, legacy_badge: false },
    };
    for (const [path, isoKey, expected] of [
      [entry, 'entry_id', e],
      [season, 'season_id', p],
    ] as const) {
      const rate = tvOperation(path + '/rating/me', 'PUT')!,
        reveal = tvOperation(path + '/reveal', 'POST')!;
      expect(tvResponse(rate, 200, { [isoKey]: expected, score: 0 })).toEqual({
        [isoKey]: expected,
        score: 0,
      });
      expect(() => tvResponse(rate, 200, { [isoKey]: c, score: 0 })).toThrow();
      expect(tvResponse(reveal, 200, { [isoKey]: expected, revealed: true })).toEqual({
        [isoKey]: expected,
        revealed: true,
      });
      expect(() => tvResponse(reveal, 200, { [isoKey]: c, revealed: true })).toThrow();
      expect(
        tvResponse(tvOperation(path + '/reviews', 'GET')!, 200, {
          revealed: true,
          reviews: [review],
        }),
      ).toEqual({ revealed: true, reviews: [review] });
    }
  });
});

it('preserves optional comments and rejects invalid values without accepting extra fields', () => {
  for (const op of ['rate', 'seriesRate', 'seasonRate'] as const) {
    expect(JSON.parse(tvBody(op, '{"score":0,"comment":"A note"}')!)).toEqual({
      score: 0,
      comment: 'A note',
    });
    expect(JSON.parse(tvBody(op, '{"score":0,"comment":null}')!)).toEqual({
      score: 0,
      comment: null,
    });
    expect(() => tvBody(op, '{"score":0,"comment":42}')).toThrow();
    expect(() => tvBody(op, JSON.stringify({ score: 0, comment: 'x'.repeat(501) }))).toThrow();
    expect(() => tvBody(op, '{"score":0,"comment":"fine","other":1}')).toThrow();
  }
});
it('only projects own comment on detail and revealed review comments', () => {
  const hidden = {
    episode_id: p,
    episode_number: 1,
    air_date: null,
    runtime: null,
    revealed: false,
    own_score: 0,
    own_comment: 'my opinion',
    can_reveal: true,
    review_count: null,
    total_score: null,
    average_rating: null,
  };
  expect(tvResponse(tvOperation(episode, 'GET')!, 200, hidden)).toMatchObject({
    own_comment: 'my opinion',
  });
  expect(
    tvResponse(tvOperation(episode + '/reviews', 'GET')!, 200, {
      revealed: false,
      reviews: [{ display_name: 'Peer', score: 3, comment: 'concealed' }],
    }),
  ).toEqual({ revealed: false, reviews: [] });
  expect(
    tvResponse(tvOperation(episode + '/reviews', 'GET')!, 200, {
      revealed: true,
      reviews: [{ display_name: 'Peer', score: 3, comment: 'shown' }],
    }),
  ).toMatchObject({ reviews: [{ comment: 'shown' }] });
});
