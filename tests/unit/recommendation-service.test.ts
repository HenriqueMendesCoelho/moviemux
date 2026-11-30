import { beforeEach, describe, expect, test, vi } from 'vitest';
const http = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock('~/core/http', () => ({ default: http }));
import { RecommendationService } from '../../src/modules/recommendations/service';

const id = 'c5495d9c-714a-4a70-a1cd-41d992b24692';
const recipient = '28a4a317-4772-4f87-9ee2-60b4c68311bb';
const draft = {
  recipient_id: recipient,
  media_type: 'TV' as const,
  tmdb_id: 100,
  title: 'Série de teste',
  poster_path: null,
  message: null,
};
const incoming = {
  recommendation_id: id,
  direction: 'INCOMING',
  counterpart: {
    display_name: 'MovieMux',
    avatar_url: null,
    progression_badge: null,
  },
  media_type: draft.media_type,
  tmdb_id: draft.tmdb_id,
  title: draft.title,
  poster_path: null,
  message: null,
  created_at: '2026-11-30T23:00:00Z',
  unread: true,
  response: null,
  responded_at: null,
};
beforeEach(() => {
  http.get.mockReset();
  http.post.mockReset();
});
describe('recommendation client service', () => {
  test('request scoped client sends fixed exact REST paths and confirms results', async () => {
    http.get.mockResolvedValueOnce({ status: 200, data: { items: [incoming], next_cursor: null } });
    await expect(RecommendationService.list('INCOMING', recipient, 10)).resolves.toEqual({
      items: [incoming],
      next_cursor: null,
    });
    expect(http.get).toHaveBeenCalledWith('/recommendations', {
      params: { direction: 'INCOMING', after: recipient, limit: 10 },
    });
    http.get.mockResolvedValueOnce({ data: { items: [], next_cursor: null } });
    await expect(RecommendationService.recipients()).resolves.toEqual({
      items: [],
      next_cursor: null,
    });
    expect(http.get).toHaveBeenLastCalledWith('/recommendations/recipients', {
      params: { limit: 20 },
    });
    http.get.mockResolvedValueOnce({ data: { count: 2 } });
    await expect(RecommendationService.unreadCount()).resolves.toBe(2);
    http.post.mockResolvedValueOnce({
      status: 201,
      data: { ...incoming, direction: 'OUTGOING', unread: false },
    });
    await expect(RecommendationService.send(draft)).resolves.toMatchObject({
      direction: 'OUTGOING',
    });
    expect(http.post).toHaveBeenCalledWith('/recommendations', draft);
    http.post.mockResolvedValueOnce({ status: 204 });
    await expect(RecommendationService.markRead(id)).resolves.toBeUndefined();
    expect(http.post).toHaveBeenLastCalledWith('/recommendations/' + id + '/read');
    const replied = {
      ...incoming,
      unread: false,
      response: 'Obrigado',
      responded_at: '2026-11-30T23:01:00Z',
    };
    http.post.mockResolvedValueOnce({ status: 200, data: replied });
    await expect(RecommendationService.respond(id, ' Obrigado ')).resolves.toEqual(replied);
    expect(http.post).toHaveBeenLastCalledWith('/recommendations/' + id + '/respond', {
      response: 'Obrigado',
    });
  });
  test('invalid draft, paging, path or empty response never makes a request', async () => {
    await expect(RecommendationService.send({ ...draft, tmdb_id: 0 })).rejects.toThrow();
    await expect(RecommendationService.markRead('invalid')).rejects.toThrow();
    await expect(RecommendationService.respond(id, ' ')).rejects.toThrow();
    await expect(RecommendationService.recipients(id, 51)).rejects.toThrow();
    await expect(RecommendationService.list('INCOMING', 'invalid')).rejects.toThrow();
    expect(http.get).not.toHaveBeenCalled();
    expect(http.post).not.toHaveBeenCalled();
  });
  test('invalid or unconfirmed upstream results fail without silently claiming success', async () => {
    http.get.mockResolvedValueOnce({ data: { items: [incoming], next_cursor: null } });
    await expect(RecommendationService.list('OUTGOING')).rejects.toThrow();
    http.post.mockResolvedValueOnce({
      status: 200,
      data: { ...incoming, direction: 'OUTGOING', unread: false },
    });
    await expect(RecommendationService.send(draft)).rejects.toThrow();
    http.post.mockResolvedValueOnce({ status: 200 });
    await expect(RecommendationService.markRead(id)).rejects.toThrow();
    http.post.mockResolvedValueOnce({
      status: 200,
      data: { ...incoming, unread: false, response: 'wrong', responded_at: '2026-11-30T23:01:00Z' },
    });
    await expect(RecommendationService.respond(id, 'right')).rejects.toThrow();
  });
});
