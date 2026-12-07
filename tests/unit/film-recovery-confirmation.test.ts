import { expect, test, vi } from 'vitest';
import {
  FilmRecoveryRequired,
  confirmFilmRecovery,
  recoveryReceipt,
} from '../../src/modules/ranking/utils/filmRecoveryConfirmation';

const movie_id = '11111111-1111-4111-8111-111111111111';
const entry_id = '22222222-2222-4222-8222-222222222222';
const removal_token = '33333333-3333-4333-8333-333333333333';
const receipt = {
  code: 'ranking.entry_recovery_required' as const,
  movie_id,
  entry_id,
  removal_token,
};
const result = { entryId: entry_id, disposition: 'existing' };

test('recovery receipt is exact and scoped, no upstream extension passes', () => {
  expect(recoveryReceipt(409, receipt)).toEqual(receipt);
  expect(recoveryReceipt(400, receipt)).toBeUndefined();
  expect(recoveryReceipt(409, { ...receipt, secret: 'no' })).toBeUndefined();
  expect(recoveryReceipt(409, { ...receipt, removal_token: 'bad' })).toBeUndefined();
});

test('cancel, changed scope and wrong expected movie never invoke recovery', async () => {
  for (const [confirm, valid] of [
    [false, true],
    [true, false],
  ] as const) {
    const recover = vi.fn().mockResolvedValue(result);
    await expect(
      confirmFilmRecovery(
        vi.fn().mockRejectedValue(new FilmRecoveryRequired(receipt)),
        async () => confirm,
        () => valid,
        recover,
      ),
    ).resolves.toBeUndefined();
    expect(recover).not.toHaveBeenCalled();
  }
  const recover = vi.fn().mockResolvedValue(result);
  await expect(
    confirmFilmRecovery(
      vi.fn().mockRejectedValue(new FilmRecoveryRequired(receipt)),
      async () => true,
      () => true,
      recover,
      entry_id,
    ),
  ).rejects.toBeInstanceOf(FilmRecoveryRequired);
  expect(recover).not.toHaveBeenCalled();
});

test('confirmed recovery makes one request and refuses stale or mismatched success', async () => {
  const attach = vi.fn().mockRejectedValue(new FilmRecoveryRequired(receipt));
  const ask = vi.fn().mockResolvedValue(true);
  const recover = vi.fn().mockResolvedValue(result);
  await expect(confirmFilmRecovery(attach, ask, () => true, recover, movie_id)).resolves.toEqual(
    result,
  );
  expect(recover).toHaveBeenCalledExactlyOnceWith(receipt);
  recover.mockResolvedValueOnce({ entryId: movie_id, disposition: 'new' });
  await expect(confirmFilmRecovery(attach, ask, () => true, recover, movie_id)).rejects.toThrow(
    'Unconfirmed film recovery result',
  );
  recover.mockRejectedValueOnce(new Error('expired'));
  await expect(confirmFilmRecovery(attach, ask, () => true, recover, movie_id)).rejects.toThrow(
    'expired',
  );
  expect(recover).toHaveBeenCalledTimes(3);
});
