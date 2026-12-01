import { beforeEach, expect, test, vi } from 'vitest';
const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock('~/core/http', () => ({ default: http }));
import { FriendshipService } from '../../src/modules/friendships/service';
const recipient = '28a4a317-4772-4f87-9ee2-60b4c68311bb';
const id = 'c5495d9c-714a-4a70-a1cd-41d992b24692';
const identity = { display_name: 'Synthetic Peer', avatar_url: null, progression_badge: null };
const candidate = { ...identity, recipient_id: recipient };
const item = { ...identity, friendship_id: id, created_at: '2026-12-01T22:30:00Z' };
beforeEach(() => {
  http.get.mockReset();
  http.post.mockReset();
  http.put.mockReset();
});
test('private client invokes only scoped fixed paths and confirms both request receipts and 204 transitions', async () => {
  http.get.mockResolvedValueOnce({ status: 200, data: { items: [candidate], next_cursor: null } });
  await expect(FriendshipService.candidates()).resolves.toEqual({
    items: [candidate],
    next_cursor: null,
  });
  expect(http.get).toHaveBeenLastCalledWith('/friendships/candidates', { params: { limit: 20 } });
  http.get.mockResolvedValueOnce({ status: 200, data: { items: [item], next_cursor: null } });
  await expect(FriendshipService.list('INCOMING', recipient, 10)).resolves.toEqual({
    items: [item],
    next_cursor: null,
  });
  expect(http.get).toHaveBeenLastCalledWith('/friendships', {
    params: { view: 'INCOMING', after: recipient, limit: 10 },
  });
  for (const status of [201, 200]) {
    http.post.mockResolvedValueOnce({ status, data: { friendship_id: id } });
    await expect(FriendshipService.request(recipient)).resolves.toEqual({ friendship_id: id });
    expect(http.post).toHaveBeenLastCalledWith('/friendships/requests', {
      recipient_id: recipient,
    });
  }
  for (const action of ['accept', 'decline', 'remove', 'block', 'unblock'] as const) {
    http.post.mockResolvedValueOnce({ status: 204 });
    await expect(FriendshipService[action](id)).resolves.toBeUndefined();
    expect(http.post).toHaveBeenLastCalledWith('/friendships/' + id + '/' + action);
  }
});
test('invalid handles or unconfirmed results are never silently accepted', async () => {
  await expect(FriendshipService.request('bad')).rejects.toThrow();
  await expect(FriendshipService.accept('bad')).rejects.toThrow();
  await expect(FriendshipService.candidates('bad')).rejects.toThrow();
  await expect(FriendshipService.list('INCOMING', undefined, 51)).rejects.toThrow();
  expect(http.get).not.toHaveBeenCalled();
  expect(http.post).not.toHaveBeenCalled();
  http.post.mockResolvedValueOnce({ status: 202, data: { friendship_id: id } });
  await expect(FriendshipService.request(recipient)).rejects.toThrow();
  http.post.mockResolvedValueOnce({
    status: 200,
    data: { friendship_id: id, recipient_id: recipient },
  });
  await expect(FriendshipService.request(recipient)).rejects.toThrow();
  http.post.mockResolvedValueOnce({ status: 200 });
  await expect(FriendshipService.block(id)).rejects.toThrow();
  http.get.mockResolvedValueOnce({
    status: 200,
    data: { items: [{ ...item, email: 'private@example.invalid' }], next_cursor: null },
  });
  await expect(FriendshipService.list('BLOCKED')).rejects.toThrow();
});

test('username methods are exact private own/lookup/request and confirm normalized response', async () => {
  const username = 'movie.fan_21';
  const state = { username, can_change_at: '2027-01-01T22:30:00Z' };
  const match = { username, ...identity };
  http.get.mockResolvedValueOnce({ status: 200, data: { username: null, can_change_at: null } });
  await expect(FriendshipService.username()).resolves.toEqual({
    username: null,
    can_change_at: null,
  });
  expect(http.get).toHaveBeenLastCalledWith('/friendships/username/me');
  http.put.mockResolvedValueOnce({ status: 200, data: state });
  await expect(FriendshipService.setUsername(' @Movie.Fan_21 ')).resolves.toEqual(state);
  expect(http.put).toHaveBeenLastCalledWith('/friendships/username/me', { username });
  http.post.mockResolvedValueOnce({ status: 200, data: match });
  await expect(FriendshipService.lookupUsername('@MOVIE.FAN_21')).resolves.toEqual(match);
  expect(http.post).toHaveBeenLastCalledWith('/friendships/lookup', { username });
  for (const status of [201, 200]) {
    http.post.mockResolvedValueOnce({ status, data: { friendship_id: id } });
    await expect(FriendshipService.requestByUsername(username)).resolves.toEqual({
      friendship_id: id,
    });
    expect(http.post).toHaveBeenLastCalledWith('/friendships/requests/by-username', { username });
  }
});
test('invalid usernames are not requested; mismatched lookup/update and unconfirmed requests fail', async () => {
  await expect(FriendshipService.setUsername('a')).rejects.toThrow();
  await expect(FriendshipService.lookupUsername('name@example.invalid')).rejects.toThrow();
  await expect(FriendshipService.requestByUsername('_abc')).rejects.toThrow();
  expect(http.put).not.toHaveBeenCalled();
  expect(http.post).not.toHaveBeenCalled();
  http.put.mockResolvedValueOnce({
    status: 200,
    data: { username: 'different', can_change_at: null },
  });
  await expect(FriendshipService.setUsername('movie.fan')).rejects.toThrow();
  http.post.mockResolvedValueOnce({ status: 200, data: { username: 'different', ...identity } });
  await expect(FriendshipService.lookupUsername('movie.fan')).rejects.toThrow();
  http.post.mockResolvedValueOnce({ status: 202, data: { friendship_id: id } });
  await expect(FriendshipService.requestByUsername('movie.fan')).rejects.toThrow();
});
