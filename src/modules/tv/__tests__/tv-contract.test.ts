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
