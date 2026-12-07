import http from '~/core/http';
import {
  isId,
  readLobby,
  readMemberPage,
  readOwnLists,
  readRoom,
  rouletteRequest,
  type Rule,
} from './contract';
function path(collection: string, event?: string) {
  if (!isId(collection) || (event !== undefined && !isId(event)))
    throw new Error('Invalid roulette scope');
  return '/movies/collections/' + collection + '/roulette' + (event ? '/' + event : '');
}
function valid<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Unconfirmed roulette response');
  return value;
}
export const RouletteService = {
  async lobby(collection: string) {
    return valid(readLobby((await http.get(path(collection))).data));
  },
  async candidates(collection: string, after?: string) {
    if (after !== undefined && !isId(after)) throw new Error('Invalid member cursor');
    return valid(
      readMemberPage(
        (await http.get(path(collection) + '/candidates', { params: after ? { after } : {} })).data,
        after,
      ),
    );
  },
  async lists(collection: string) {
    return valid(readOwnLists((await http.get(path(collection) + '/lists')).data));
  },
  async create(collection: string, rule: Rule, invitees: string[]) {
    const data = valid(rouletteRequest('create', { rule, invitees }));
    return valid(readRoom((await http.post(path(collection), data)).data));
  },
  async room(collection: string, event: string) {
    return valid(readRoom((await http.get(path(collection, event))).data, event));
  },
  async consent(collection: string, event: string, ids: string[]) {
    const data = valid(rouletteRequest('consent', { accepted: true, list_ids: ids }));
    return valid(
      readRoom((await http.put(path(collection, event) + '/consent', data)).data, event),
    );
  },
  async spin(collection: string, event: string, revision: number) {
    const data = valid(rouletteRequest('spin', { expected_revision: revision }));
    return valid(readRoom((await http.post(path(collection, event) + '/spin', data)).data, event));
  },
  async leave(collection: string, event: string) {
    if ((await http.delete(path(collection, event) + '/participation')).status !== 204)
      throw new Error('Unconfirmed leave');
  },
  async close(collection: string, event: string) {
    if ((await http.delete(path(collection, event))).status !== 204)
      throw new Error('Unconfirmed close');
  },
};
