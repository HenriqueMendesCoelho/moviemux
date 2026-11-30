import { expect, test, vi } from 'vitest';
const http = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn(), post: vi.fn() }));
vi.mock('~/core/http', () => ({ default: http }));
import service from '../../src/modules/ranking/services/RankingAdmissionService';
const id = '11111111-1111-4111-8111-111111111111';
const item = '22222222-2222-4222-8222-222222222222';
const endpoint = '/movies/collections/' + id;
test('exact owner admission and waitlist methods and safe receipt projections', async () => {
  const config = { admission: 'APPROVAL', pending_count: 1 };
  const row = {
    request_id: item,
    display_name: 'private@example.invalid',
    requested_at: '2026-11-30T00:00:00Z',
  };
  http.get
    .mockResolvedValueOnce({ status: 200, data: config })
    .mockResolvedValueOnce({ status: 200, data: [row] });
  await expect(service.settings(id)).resolves.toEqual(config);
  await expect(service.waitlist(id)).resolves.toEqual([{ ...row, display_name: null }]);
  expect(http.get.mock.calls).toEqual([
    [endpoint + '/settings/admission', { signal: undefined }],
    [endpoint + '/waitlist', { signal: undefined }],
  ]);
  http.put.mockResolvedValue({ status: 200, data: config });
  await expect(service.save(id, 'APPROVAL')).resolves.toEqual(config);
  expect(http.put).toHaveBeenCalledExactlyOnceWith(endpoint + '/settings/admission', {
    admission: 'APPROVAL',
    confirm: true,
  });
  http.post.mockResolvedValue({ status: 204, data: '' });
  await service.decide(id, item, 'approve');
  expect(http.post).toHaveBeenCalledExactlyOnceWith(endpoint + '/waitlist/' + item + '/approve');
  http.get.mockResolvedValueOnce({ status: 200, data: [{ ...row, email: 'extra' }] });
  await expect(service.waitlist(id)).rejects.toThrow();
  http.get.mockResolvedValueOnce({ status: 200, data: { ...config, pending_count: 51 } });
  await expect(service.settings(id)).rejects.toThrow();
});
