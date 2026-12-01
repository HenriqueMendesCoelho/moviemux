import { shallowRef, type ShallowRef } from 'vue';
import { useUserStore } from '~/core/stores/UserStore';
import { rankingIdPattern } from '../services/RankingService';
import type { ImportReceipt } from '../services/RankingTmdbPickerService';

export type CollectionEntryChange = ImportReceipt & { revision: number; session: string };
type Channel = { next: number; entries: ShallowRef<Map<string, CollectionEntryChange>> };
// Per-app UserStore identity, not module-wide account persistence or serialized storage.
const channels = new WeakMap<object, Channel>();
export function useCollectionEntryChanges() {
  const user = useUserStore();
  let channel = channels.get(user);
  if (!channel) {
    channel = { next: 0, entries: shallowRef(new Map()) };
    channels.set(user, channel);
  }
  const state = channel;
  function session() {
    return user.user.isLoged ? JSON.stringify([user.user.id, user.user.generation]) : '';
  }
  function latest(rankingId: string) {
    const change = state.entries.value.get(rankingId);
    return change?.session === session() ? change : undefined;
  }
  function record(rankingId: string, receipt: ImportReceipt) {
    const scope = session();
    if (
      !scope ||
      !rankingIdPattern.test(rankingId) ||
      !rankingIdPattern.test(receipt.entryId) ||
      !['new', 'existing', 'verified'].includes(receipt.disposition)
    )
      return;
    const entries = new Map(
      [...state.entries.value].filter(([, value]) => value.session === scope),
    );
    entries.delete(rankingId);
    entries.set(rankingId, {
      entryId: receipt.entryId,
      disposition: receipt.disposition,
      session: scope,
      revision: ++state.next,
    });
    while (entries.size > 16) entries.delete(entries.keys().next().value!);
    state.entries.value = entries;
  }
  return { latest, record };
}
