import api from '~/core/http';
import type {
  Admission,
  Capability,
  Collection,
  Episode,
  EpisodeDetail,
  Entry,
  Invite,
  Member,
  Page,
  Reviews,
  RatingScope,
  ScopedRating,
  Season,
  Series,
} from './contract';
const base = '/tv/collections';
const path = (collection: string) => base + '/' + collection;
const entry = (collection: string, id: string) => path(collection) + '/entries/' + id;
const episode = (collection: string, e: string, id: string) =>
  entry(collection, e) + '/episodes/' + id;
const scopedRating = (collection: string, id: string, scope: RatingScope) =>
  entry(collection, id) + (scope.kind === 'season' ? '/seasons/' + scope.seasonId : '');
export const tvApi = {
  list: async (after?: string) =>
    (await api.get<Page<Collection>>(base, { params: { limit: 50, after } })).data,
  create: async (name: string, admission: Admission) =>
    (await api.post<Collection>(base, { name, admission })).data,
  get: async (id: string) => (await api.get<Collection>(path(id))).data,
  admission: async (id: string) =>
    (await api.get<{ admission: Admission; state: 'MEMBER' | 'NONE' }>(path(id) + '/admission'))
      .data,
  join: async (id: string) => api.post(path(id) + '/join'),
  inbox: async () =>
    (await api.get<{ items: Invite[] }>(base + '/invitations/incoming')).data.items,
  accept: async (id: string, invitation: string) =>
    api.post(path(id) + '/invitations/' + invitation + '/accept'),
  setAdmission: async (id: string, admission: Admission) =>
    (await api.put<Collection>(path(id) + '/settings/admission', { admission, confirm: true }))
      .data,
  invite: async (id: string, email: string) => api.post(path(id) + '/invitations/email', { email }),
  members: async (id: string) => (await api.get<Member[]>(path(id) + '/members')).data,
  grants: async (id: string, member: string, capabilities: Capability[]) =>
    api.put(path(id) + '/members/' + member + '/capabilities', { capabilities }),
  entries: async (id: string, after?: string) =>
    (await api.get<Page<Entry>>(path(id) + '/entries', { params: { after, limit: 50 } })).data,
  search: async (query: string, language: string, page = 1) =>
    (
      await api.get<{ items: Series[]; page: number; total_pages: number }>('/tv/catalog/search', {
        params: { query, language, page },
      })
    ).data,
  add: async (id: string, tmdb_id: number) =>
    (await api.post<Entry>(path(id) + '/entries/tmdb', { tmdb_id })).data,
  seasons: async (id: string, e: string) =>
    (await api.get<Season[]>(entry(id, e) + '/seasons')).data,
  sync: async (id: string, e: string, s: string) =>
    api.post(entry(id, e) + '/seasons/' + s + '/sync'),
  episodes: async (id: string, e: string, s: string) =>
    (await api.get<Episode[]>(entry(id, e) + '/seasons/' + s + '/episodes')).data,
  scopeRating: async (id: string, e: string, scope: RatingScope) =>
    (
      await api.get<ScopedRating>(
        scopedRating(id, e, scope) + (scope.kind === 'series' ? '/rating' : ''),
      )
    ).data,
  scopeReviews: async (id: string, e: string, scope: RatingScope) =>
    (await api.get<Reviews>(scopedRating(id, e, scope) + '/reviews')).data,
  scopeRate: async (
    id: string,
    e: string,
    scope: RatingScope,
    score: number,
    comment?: string | null,
  ) =>
    api.put(scopedRating(id, e, scope) + '/rating/me', {
      score,
      ...(comment === undefined ? {} : { comment }),
    }),
  scopeReveal: async (id: string, e: string, scope: RatingScope) =>
    api.post(scopedRating(id, e, scope) + '/reveal'),
  episode: async (id: string, e: string, p: string) =>
    (await api.get<EpisodeDetail>(episode(id, e, p))).data,
  reviews: async (id: string, e: string, p: string) =>
    (await api.get<Reviews>(episode(id, e, p) + '/reviews')).data,
  rate: async (id: string, e: string, p: string, score: number, comment?: string | null) =>
    api.put(episode(id, e, p) + '/rating/me', {
      score,
      ...(comment === undefined ? {} : { comment }),
    }),
  reveal: async (id: string, e: string, p: string) => api.post(episode(id, e, p) + '/reveal'),
};
