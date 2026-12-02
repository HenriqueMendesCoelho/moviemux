import ranking, { type RankingSummary } from './RankingService';
import catalog from './RankingCatalogService';
import picker, {
  catalogPickerQuery,
  type CatalogPickerLanguage,
} from './RankingCatalogPickerService';
import tmdb, { type ImportReceipt } from './RankingTmdbPickerService';
import reviews from './CollectionRoundReviewsService';
import { normalizeRatingComment } from '../utils/ratingComment';
import rate, { validOwnScore } from './RankingOwnRatingService';
import { isValidEntryDescription, normalizeEntryDescription } from '../utils/entryDescription';

export interface QuickCollectionFilm {
  tmdbId: number;
  title: string;
  originalTitle?: string | null;
  poster?: string | null;
  year?: string;
}
export const validQuickFilm = (film: QuickCollectionFilm) =>
  Number.isInteger(film.tmdbId) &&
  film.tmdbId > 0 &&
  film.tmdbId <= 2147483647 &&
  !!film.title.trim();
export const eligibleCollection = (row: RankingSummary) =>
  row.archived !== true &&
  row.capabilities.includes('READ') &&
  (row.owned === true || row.capabilities.includes('ADD_ENTRY'));
export const mayRate = (row: RankingSummary) =>
  eligibleCollection(row) && (row.owned === true || row.capabilities.includes('RATE_OWN'));

export async function quickCollections(signal: AbortSignal) {
  const rows = new Map<string, RankingSummary>();
  const seen = new Set<string>();
  let after: string | undefined;
  for (let page = 0; page < 100; page++) {
    const response = await ranking.list(after, signal, 50);
    if (signal.aborted) throw new Error('Expired collection request');
    for (const row of response.items) if (eligibleCollection(row)) rows.set(row.ranking_id, row);
    if (!response.next_cursor) return [...rows.values()];
    if (seen.has(response.next_cursor)) throw new Error('Invalid collection cursor');
    seen.add(response.next_cursor);
    after = response.next_cursor;
  }
  throw new Error('Collection choices exceeded the supported page bound');
}
export async function exactCatalogFilm(
  id: string,
  film: QuickCollectionFilm,
  language: CatalogPickerLanguage,
  signal?: AbortSignal,
) {
  if (!validQuickFilm(film)) throw new Error('Invalid film');
  const titles = [
    ...new Set(
      [film.title, film.originalTitle ?? '']
        .map(catalogPickerQuery)
        .filter((x): x is string => x !== null),
    ),
  ];
  for (const title of titles) {
    for (let page = 1; page <= 20; page++) {
      const found = await picker.search(id, title, page, language, signal);
      if (signal?.aborted) throw new Error('Expired film lookup');
      const matches = found.items.filter((item) => item.tmdb_id === film.tmdbId);
      if (matches.length > 1) throw new Error('Ambiguous canonical film');
      if (matches[0]) return matches[0];
      if (!found.has_more) break;
    }
  }
}
export class QuickAddUnavailable extends Error {
  constructor(readonly kind: 'permission' | 'provider' | 'rating') {
    super(kind);
  }
}
export async function attachQuickFilm(
  destination: string,
  film: QuickCollectionFilm,
  note: string,
  language: CatalogPickerLanguage,
  providerEnabled: boolean,
  signal: AbortSignal,
  wantsRating = false,
): Promise<ImportReceipt> {
  if (!validQuickFilm(film) || !isValidEntryDescription(note))
    throw new Error('Invalid collection draft');
  const fresh = await catalog.summary(destination, signal);
  if (signal.aborted || !eligibleCollection(fresh)) throw new QuickAddUnavailable('permission');
  if (wantsRating && !mayRate(fresh)) throw new QuickAddUnavailable('rating');
  const match = await exactCatalogFilm(destination, film, language, signal);
  if (signal.aborted) throw new Error('Expired film lookup');
  if (match?.already_added && match.entry_id)
    return { entryId: match.entry_id, disposition: 'existing' };
  const description = normalizeEntryDescription(note);
  if (match) return picker.add(destination, match.movie_id, description);
  if (!providerEnabled) throw new QuickAddUnavailable('provider');
  return tmdb.add(destination, film.tmdbId, true, description);
}
export async function firstRoundScope(destination: string, entryId: string, signal?: AbortSignal) {
  const fresh = await catalog.summary(destination, signal);
  if (!mayRate(fresh)) throw new QuickAddUnavailable('rating');
  const rounds = await catalog.rounds(destination, entryId, undefined, signal);
  const first = rounds.items.filter((item) => item.number === 1);
  if (first.length !== 1 || signal?.aborted) throw new QuickAddUnavailable('rating');
  return {
    rankingId: destination,
    entryId,
    roundId: first[0]!.round_id,
    revealed: first[0]!.revealed,
  };
}
export async function readQuickRating(
  destination: string,
  entryId: string,
  score: number,
  signal?: AbortSignal,
  comment?: string | null,
) {
  const normalized = normalizeRatingComment(comment);
  if (!validOwnScore(score)) throw new Error('Invalid score');
  const scope = await firstRoundScope(destination, entryId, signal);
  const own = await reviews.own(scope, signal);
  if (signal?.aborted) throw new Error('Expired score read');
  if (!own.present && (scope.revealed !== false || own.recoverableUntil))
    throw new QuickAddUnavailable('rating');
  return {
    scope,
    status: own.present
      ? own.score === score && normalizeRatingComment(own.comment) === normalized
        ? 'confirmed'
        : 'occupied'
      : 'absent',
  } as const;
}
export async function submitQuickRating(
  destination: string,
  entryId: string,
  score: number,
  signal: AbortSignal,
  comment?: string | null,
) {
  const { scope, status } = await readQuickRating(destination, entryId, score, signal, comment);
  if (status !== 'absent') return status;
  if (signal.aborted) throw new Error('Expired score read');
  if (comment === undefined) await rate(scope.rankingId, scope.roundId, 'create', score);
  else await rate(scope.rankingId, scope.roundId, 'create', score, comment);
  return 'confirmed' as const;
}
