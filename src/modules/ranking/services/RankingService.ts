import api from '~/core/http';
export interface RankingSummary {
  ranking_id: string;
  name: string | null;
  visibility: 'PUBLIC' | 'PRIVATE' | 'UNLISTED';
  admission: 'OPEN' | 'APPROVAL' | 'INVITATION';
  capabilities: string[];
  owned?: boolean;
  archived?: boolean;
  movieCount?: number;
  memberCount?: number;
  coverImages?: string[];
  lastActivityAt?: string | null;
  createdAt?: string;
}
export interface RankingPage {
  items: RankingSummary[];
  next_cursor: string | null;
}
export type CreateRanking = Pick<RankingSummary, 'visibility' | 'admission'> & { name: string };
export const rankingIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function validRankingName(name: string) {
  const length = Array.from(name.trim()).length;
  return length > 0 && length <= 120;
}
export function rankingSummary(value: unknown): RankingSummary {
  if (!value || typeof value !== 'object') throw new Error('Invalid ranking response');
  const v = value as Record<string, unknown>;
  if (
    typeof v.ranking_id !== 'string' ||
    !rankingIdPattern.test(v.ranking_id) ||
    !(v.name === null || typeof v.name === 'string') ||
    !['PUBLIC', 'PRIVATE', 'UNLISTED'].includes(String(v.visibility)) ||
    !['OPEN', 'APPROVAL', 'INVITATION'].includes(String(v.admission)) ||
    !Array.isArray(v.capabilities) ||
    !v.capabilities.every((c) => typeof c === 'string')
  )
    throw new Error('Invalid ranking response');
  return {
    ranking_id: v.ranking_id,
    name: v.name as string | null,
    visibility: v.visibility as RankingSummary['visibility'],
    admission: v.admission as RankingSummary['admission'],
    capabilities: [...v.capabilities] as string[],
    ...(typeof v.owned === 'boolean' ? { owned: v.owned } : {}),
    ...(typeof v.archived === 'boolean' ? { archived: v.archived } : {}),
    ...(typeof v.movie_count === 'number' &&
    Number.isSafeInteger(v.movie_count) &&
    v.movie_count >= 0
      ? { movieCount: v.movie_count }
      : {}),
    ...(typeof v.member_count === 'number' &&
    Number.isSafeInteger(v.member_count) &&
    v.member_count >= 0
      ? { memberCount: v.member_count }
      : {}),
    ...(Array.isArray(v.cover_images) &&
    v.cover_images.length <= 4 &&
    v.cover_images.every((x) => typeof x === 'string')
      ? { coverImages: [...v.cover_images] as string[] }
      : {}),
    ...(typeof v.created_at === 'string' && Number.isFinite(Date.parse(v.created_at))
      ? { createdAt: v.created_at }
      : {}),
    ...(v.last_activity_at === null ||
    (typeof v.last_activity_at === 'string' && Number.isFinite(Date.parse(v.last_activity_at)))
      ? { lastActivityAt: v.last_activity_at }
      : {}),
  };
}
export default {
  async list(after?: string, signal?: AbortSignal, limit = 20): Promise<RankingPage> {
    if (after && !rankingIdPattern.test(after)) throw new Error('Invalid ranking cursor');
    if (!Number.isInteger(limit) || limit < 1 || limit > 100)
      throw new Error('Invalid ranking page size');
    const { data } = await api.get('/movies/collections', {
      params: { limit, ...(after ? { after } : {}) },
      signal,
    });
    if (
      !data ||
      !Array.isArray(data.items) ||
      !(
        data.next_cursor === null ||
        (typeof data.next_cursor === 'string' && rankingIdPattern.test(data.next_cursor))
      )
    )
      throw new Error('Invalid ranking page');
    return { items: data.items.map(rankingSummary), next_cursor: data.next_cursor };
  },
  async create(input: CreateRanking): Promise<RankingSummary> {
    if (!validRankingName(input.name)) throw new Error('Invalid ranking name');
    const { data, status } = await api.post('/movies/collections', {
      name: input.name.trim(),
      visibility: input.visibility,
      admission: input.admission,
    });
    if (status !== 201) throw new Error('Unconfirmed ranking creation');
    return rankingSummary(data);
  },
};
