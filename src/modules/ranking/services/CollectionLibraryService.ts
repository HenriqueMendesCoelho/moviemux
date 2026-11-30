import api from '~/core/http';
import { rankingIdPattern } from './RankingService';
import {
  libraryPage,
  libraryDetail,
  libraryRoundPage,
  entryDescriptionReceipt,
  type CollectionOrder,
} from '../utils/collectionLibraryContract';
import { isValidEntryDescription, normalizeEntryDescription } from '../utils/entryDescription';
function path(id: string) {
  if (!rankingIdPattern.test(id)) throw new Error('Invalid collection');
  return `/movies/collections/${id}/library`;
}
export default {
  async browse(
    collection: string,
    query: {
      title?: string;
      genres?: number[];
      sort?: CollectionOrder;
      page?: number;
      size?: number;
      language?: string;
    },
    signal?: AbortSignal,
  ) {
    const { data } = await api.get(path(collection), {
      signal,
      params: { ...query, genres: query.genres?.join(',') },
    });
    return libraryPage(data);
  },
  async rounds(collection: string, entry: string, before?: number, signal?: AbortSignal) {
    if (!rankingIdPattern.test(entry)) throw new Error('Invalid film');
    const { data } = await api.get(`${path(collection)}/${entry}/rounds`, {
      signal,
      params: { limit: 20, before },
    });
    return libraryRoundPage(data);
  },
  async saveEntryDescription(
    collection: string,
    entry: string,
    value: string,
    signal?: AbortSignal,
  ) {
    if (!rankingIdPattern.test(collection) || !rankingIdPattern.test(entry))
      throw new Error('Invalid collection entry');
    if (!isValidEntryDescription(value)) throw new Error('Invalid collection entry description');
    const { data } = await api.put(
      `/movies/collections/${collection}/entries/${entry}/description`,
      { entry_description: normalizeEntryDescription(value) },
      { signal },
    );
    const confirmed = entryDescriptionReceipt(data);
    if (confirmed !== normalizeEntryDescription(value))
      throw new Error('Unconfirmed entry description');
    return confirmed;
  },
  async detail(collection: string, entry: string, signal?: AbortSignal) {
    if (!rankingIdPattern.test(entry)) throw new Error('Invalid film');
    const { data } = await api.get(`${path(collection)}/${entry}`, { signal });
    return libraryDetail(data, entry);
  },
};
