import http from '~/core/http';
import {
  FRIENDSHIP_DEFAULT_LIMIT,
  isFriendshipId,
  isFriendshipLimit,
  isFriendshipView,
  readFriendshipCandidates,
  readFriendshipPage,
  readFriendshipReceipt,
  normalizeFriendshipUsername,
  readFriendshipUsernameState,
  readFriendshipUsernameResult,
  type FriendshipAction,
  type FriendshipView,
} from './contract';

const root = '/friendships';
function confirmed<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('Unconfirmed friendship response');
  return value;
}
function paging(after: string | undefined, limit: number) {
  if (!isFriendshipLimit(limit) || (after !== undefined && !isFriendshipId(after)))
    throw new Error('Invalid friendship page');
  return { limit, ...(after === undefined ? {} : { after }) };
}
async function transition(id: string, action: FriendshipAction) {
  if (!isFriendshipId(id)) throw new Error('Invalid friendship');
  const result = await http.post(root + '/' + id + '/' + action);
  if (result.status !== 204) throw new Error('Unconfirmed friendship action');
}
function usernameBody(input: string) {
  const username = normalizeFriendshipUsername(input);
  if (!username) throw new Error('Invalid username');
  return { username };
}
export const FriendshipService = {
  async username() {
    const result = await http.get(root + '/username/me');
    if (result.status !== 200) throw new Error('Unconfirmed username state');
    return confirmed(readFriendshipUsernameState(result.data));
  },
  async setUsername(input: string) {
    const body = usernameBody(input);
    const result = await http.put(root + '/username/me', body);
    const state = confirmed(readFriendshipUsernameState(result.data));
    if (result.status !== 200 || state.username !== body.username)
      throw new Error('Unconfirmed username update');
    return state;
  },
  async lookupUsername(input: string) {
    const body = usernameBody(input);
    const result = await http.post(root + '/lookup', body);
    const identity = confirmed(readFriendshipUsernameResult(result.data));
    if (result.status !== 200 || identity.username !== body.username)
      throw new Error('Unconfirmed username lookup');
    return identity;
  },
  async requestByUsername(input: string) {
    const body = usernameBody(input);
    const result = await http.post(root + '/requests/by-username', body);
    if (result.status !== 200 && result.status !== 201)
      throw new Error('Unconfirmed friendship request');
    return confirmed(readFriendshipReceipt(result.data));
  },

  async candidates(after?: string, limit = FRIENDSHIP_DEFAULT_LIMIT) {
    const result = await http.get(root + '/candidates', { params: paging(after, limit) });
    return confirmed(readFriendshipCandidates(result.data, limit, after));
  },
  async list(view: FriendshipView, after?: string, limit = FRIENDSHIP_DEFAULT_LIMIT) {
    if (!isFriendshipView(view)) throw new Error('Invalid friendship view');
    const result = await http.get(root, { params: { view, ...paging(after, limit) } });
    return confirmed(readFriendshipPage(result.data, limit, after));
  },
  async request(recipientId: string) {
    if (!isFriendshipId(recipientId)) throw new Error('Invalid recipient');
    const result = await http.post(root + '/requests', { recipient_id: recipientId });
    if (result.status !== 201 && result.status !== 200)
      throw new Error('Unconfirmed friendship request');
    return confirmed(readFriendshipReceipt(result.data));
  },
  accept: (id: string) => transition(id, 'accept'),
  decline: (id: string) => transition(id, 'decline'),
  remove: (id: string) => transition(id, 'remove'),
  block: (id: string) => transition(id, 'block'),
  unblock: (id: string) => transition(id, 'unblock'),
};
