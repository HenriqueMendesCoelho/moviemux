import { describe, expect, it } from 'vitest';
import {
  preferenceBody,
  preferenceOperation,
  preferenceResponse,
} from '../../src/server/utils/collection-preference';
const id = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
describe('preferred collection', () => {
  it('limits operations to the canonical account endpoint', () => {
    expect(preferenceOperation('/user/movie-collection-preference', 'GET')).toBe('GET');
    expect(preferenceOperation('/user/movie-collection-preference', 'POST')).toBeUndefined();
    expect(preferenceOperation('/user/movie-collection-preference?x=1', 'GET')).toBeUndefined();
  });
  it('requires exact choice without unrelated fields and rejects duplicates', () => {
    expect(preferenceBody('PUT', JSON.stringify({ ranking_id: id }), 'application/json')).toBe(
      JSON.stringify({ ranking_id: id }),
    );
    expect(() =>
      preferenceBody('PUT', JSON.stringify({ ranking_id: id, user_id: id }), 'application/json'),
    ).toThrow();
    expect(() =>
      preferenceBody('PUT', `{"ranking_id":"${id}","ranking_id":"${id}"}`, 'application/json'),
    ).toThrow();
    expect(() => preferenceBody('DELETE', '{}')).toThrow();
  });
  it('requires confirmed responses and supports unset values', () => {
    expect(preferenceResponse('GET', 200, '{"ranking_id":null}')).toEqual({
      status: 200,
      data: { ranking_id: null },
    });
    expect(preferenceResponse('DELETE', 204, '')).toEqual({ status: 204, data: null });
    expect(
      preferenceResponse(
        'PUT',
        200,
        JSON.stringify({ ranking_id: id }),
        JSON.stringify({ ranking_id: id }),
      ),
    ).toEqual({ status: 200, data: { ranking_id: id } });
    expect(() =>
      preferenceResponse('PUT', 200, '{"ranking_id":null}', JSON.stringify({ ranking_id: id })),
    ).toThrow();
    expect(() =>
      preferenceResponse('GET', 200, JSON.stringify({ ranking_id: id, user_id: id })),
    ).toThrow();
  });
});
