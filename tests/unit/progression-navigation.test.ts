import { expect, test, vi } from 'vitest';
import { createProgressionNavigationTracker } from '../../src/modules/progression/utils/navigationTracker';
import { navigationForRoute } from '../../src/modules/progression/utils/progressionContract';

const uuid = '28a4a317-4772-4f87-9ee2-60b4c68311bb';
const profile = { name: 'profile', params: {} };
const discover = { name: 'movie-discover', params: {} };
const collection = { name: 'ranking-detail', params: { rankingId: uuid } };
const film = { name: 'collection-film', params: { rankingId: uuid, entryId: uuid } };
const login = { name: 'login', params: {} };
const start = { name: 'collection-start', params: {} };

test('initial route hydration, direct URL and reload never send a navigation award', () => {
  for (const route of [profile, discover, collection, film]) {
    const send = vi.fn();
    const tracker = createProgressionNavigationTracker(send, () => true);
    tracker.transition(route); // router hydration before app:mounted
    tracker.seed(route);
    tracker.transition(route); // same semantic route; query/hash may differ
    expect(send).not.toHaveBeenCalled();
  }
});

test('startup login/preferred resolver chain is read-only; later intentional traversal can earn', () => {
  const send = vi.fn();
  const tracker = createProgressionNavigationTracker(send, () => true);
  tracker.seed(login);
  tracker.transition(start);
  tracker.transition(collection);
  expect(send).not.toHaveBeenCalled();
  tracker.transition(profile);
  tracker.transition(start); // deliberate in-app navigation
  tracker.transition(collection);
  expect(send.mock.calls).toEqual([
    [{ action: 'OPEN_PROFILE' }],
    [{ action: 'OPEN_COLLECTION', collection_id: uuid }],
  ]);
});

test('successful committed semantic transitions send once while failures and duplicates send none', () => {
  const send = vi.fn();
  const tracker = createProgressionNavigationTracker(send, () => true);
  tracker.seed(profile);
  tracker.transition(discover, true);
  tracker.transition(discover);
  tracker.transition({ ...discover, params: {} });
  tracker.transition(film);
  tracker.transition(film);
  expect(send.mock.calls).toEqual([
    [{ action: 'OPEN_DISCOVER' }],
    [{ action: 'OPEN_MOVIE_ENTRY', collection_id: uuid, entry_id: uuid }],
  ]);
});

test('background or unauthenticated transition is not replayed on focus/auth change', () => {
  const send = vi.fn();
  let eligible = false;
  const tracker = createProgressionNavigationTracker(send, () => eligible);
  tracker.seed(profile);
  tracker.transition(discover);
  eligible = true;
  tracker.transition(discover);
  expect(send).not.toHaveBeenCalled();
  tracker.transition(collection);
  expect(send).toHaveBeenCalledOnce();
});

test('neutral shared/public and TV routes do not inspect params; later supported visit may earn', () => {
  const send = vi.fn();
  const tracker = createProgressionNavigationTracker(send, () => true);
  tracker.seed(profile);
  const unread = new Proxy(
    {},
    {
      get() {
        throw new Error('Neutral route params must not be read');
      },
    },
  );
  for (const name of [
    'shared-collection',
    'public-collection',
    'public-collection-directory',
    'tv-collection-detail',
    'tv-episode',
    'collection-settings',
  ]) {
    const route = { name, params: unread };
    expect(navigationForRoute(route)).toBeUndefined();
    tracker.transition(route);
  }
  expect(send).not.toHaveBeenCalled();
  tracker.transition(profile);
  expect(send).toHaveBeenCalledOnce();
  expect(send).toHaveBeenCalledWith({ action: 'OPEN_PROFILE' });
});
