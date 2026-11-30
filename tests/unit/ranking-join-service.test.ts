import { afterEach, expect, test, vi } from 'vitest';
const http = vi.hoisted(() => ({ post: vi.fn(), get: vi.fn() }));
vi.mock('~/core/http', () => ({ default: http }));
import join, {
  canonicalJoinId,
  canonicalShareToken,
  visitorAdmission,
  requestAdmission,
  joinSharedRanking,
} from '../../src/modules/ranking/services/RankingJoinService';
const id = 'abcdefab-2222-4222-8222-222222222222';
afterEach(() => vi.resetAllMocks());
test('canonical lowercase UUID and exact bodyless scoped POST', async () => {
  http.post.mockResolvedValue({ status: 204, data: '' });
  expect(canonicalJoinId(id.toUpperCase())).toBe(id);
  await join(id.toUpperCase());
  expect(http.post.mock.calls).toEqual([[`/movies/collections/${id}/join`]]);
});
test.each([undefined, [], {}, '../join', 'abc', 'abcdefab-2222-4222-8222-222222222222?another=1'])(
  'invalid route %s is not forwarded',
  async (value) => {
    expect(canonicalJoinId(value)).toBeNull();
    await expect(join(value as string)).rejects.toThrow();
    expect(http.post).not.toHaveBeenCalled();
  },
);
test.each([
  { status: 200, data: null },
  { status: 204, data: { title: 'forbidden' } },
  { status: 202, data: '' },
])('rejects unconfirmed response', async (response) => {
  http.post.mockResolvedValue(response);
  await expect(join(id)).rejects.toThrow();
});

test('visitor policy read and request use exact canonical scoped endpoints', async () => {
  http.get.mockResolvedValue({ status: 200, data: { admission: 'APPROVAL', state: 'NONE' } });
  http.post.mockResolvedValue({ status: 202, data: '' });
  const signal = new AbortController().signal;
  expect(await visitorAdmission(id, signal)).toEqual({ admission: 'APPROVAL', state: 'NONE' });
  await requestAdmission(id);
  expect(http.get).toHaveBeenCalledExactlyOnceWith(`/movies/collections/${id}/admission`, {
    headers: {},
    signal,
  });
  expect(http.post).toHaveBeenCalledExactlyOnceWith(
    `/movies/collections/${id}/waitlist`,
    undefined,
    { headers: {} },
  );
});
test('shared authenticated admission sends capability solely as exact header', async () => {
  const token = 'A'.repeat(43);
  expect(canonicalShareToken(token)).toBe(token);
  http.get.mockResolvedValue({ status: 200, data: { admission: 'OPEN', state: 'NONE' } });
  http.post
    .mockResolvedValueOnce({ status: 202, data: '' })
    .mockResolvedValueOnce({ status: 204, data: '' });
  await visitorAdmission(id, undefined, token);
  await requestAdmission(id, token);
  await joinSharedRanking(token);
  const headers = { 'X-MovieMux-Share': token };
  expect(http.get).toHaveBeenCalledExactlyOnceWith('/movies/collections/shared/admission', {
    headers,
    signal: undefined,
  });
  expect(http.post.mock.calls).toEqual([
    ['/movies/collections/shared/waitlist', undefined, { headers }],
    ['/movies/collections/shared/join', undefined, { headers }],
  ]);
  await expect(joinSharedRanking(token.slice(0, -1) + 'B')).rejects.toThrow();
  expect(http.post).toHaveBeenCalledTimes(2);
});
test('private or malformed visitor responses cannot enable action', async () => {
  http.get.mockResolvedValue({
    status: 200,
    data: { admission: 'OPEN', state: 'NONE', name: 'private' },
  });
  await expect(visitorAdmission(id)).rejects.toThrow();
  http.post.mockResolvedValue({ status: 202, data: { token: 'untrusted' } });
  await expect(requestAdmission(id)).rejects.toThrow();
});
