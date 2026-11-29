import { expect, test } from 'vitest';
import {
  collectionArchiveOperation,
  archiveBody,
  archiveResponse,
} from '../../src/server/utils/collection-archive';
const path = '/rankings/11111111-1111-4111-8111-111111111111/settings/archive';
test('archive has explicit confirmation and definitive timestamp receipt', () => {
  expect(collectionArchiveOperation(path, 'POST')).toBe(true);
  expect(collectionArchiveOperation(path, 'DELETE')).toBe(false);
  expect(archiveBody('{"confirm":true}', 'application/json')).toBe('{"confirm":true}');
  expect(() => archiveBody('{"confirm":false}', 'application/json')).toThrow();
  expect(() => archiveBody('{"confirm":true,"other":true}', 'application/json')).toThrow();
  expect(archiveResponse(200, { archived_at: '2026-11-29T21:00:00Z' })).toEqual({
    status: 200,
    data: { archived_at: '2026-11-29T21:00:00Z' },
  });
});
