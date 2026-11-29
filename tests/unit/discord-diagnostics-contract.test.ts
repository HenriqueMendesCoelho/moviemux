import { expect, test } from 'vitest';
import { discordDiagnostics } from '../../src/modules/ranking/utils/discordDiagnosticsContract';
test('returns configured and aggregate delivery counts only', () => {
  const raw = {
    configured: true,
    dispatch_enabled: false,
    pending_count: 1,
    reserved_count: 2,
    exhausted_count: 0,
    webhookUrl: 'private',
  };
  const expected = {
    configured: true,
    dispatch_enabled: false,
    pending_count: 1,
    reserved_count: 2,
    exhausted_count: 0,
  };
  expect(discordDiagnostics(raw)).toEqual(expected);
  expect(() => discordDiagnostics({ ...raw, pending_count: -1 })).toThrow();
});
