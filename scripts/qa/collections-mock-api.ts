/** Local, deterministic QA fixtures only. Never deploy this server or use its tokens in production. */
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const port = Number(process.env.QA_API_PORT || 3001);
const origin = `http://127.0.0.1:${port}`;
const now = new Date().toISOString();
let qaProgressLevel = Math.max(1, Number(process.env.QA_PROGRESSION_LEVEL) || 93);
const qaProgressMilestones = [
  10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000,
];
const qaProgressAccount = '614c1002-3cac-4be4-8bb6-6ff252cfe345';
const qaProgressOther = '614c1002-3cac-4be4-8bb6-6ff252cfe346';
const qaLegacy = new Map<string, boolean>([
  [qaProgressAccount, true],
  [qaProgressOther, false],
]);
let qaNavigationCount = 0;
const qaRecommendations = process.env.QA_RECOMMENDATIONS === 'true';
const qaAvatars = process.env.QA_PROFILE_AVATAR === 'true';
const avatarId = (n: number) => '/avatars/75000000-0000-4000-8000-' + String(n).padStart(12, '0');
const peerAvatar = qaAvatars ? avatarId(1) : null;
const scopedAvatar = process.env.QA_SCOPED_AVATARS === 'true' ? { avatar_url: peerAvatar } : {};
let ownAvatar: string | null = null;
let ownAvatarCrop: Buffer | null = null;
let avatarVersion = 1;
let avatarCalls = 0;
let avatarWrites = 0;
const avatarJpegOne = qaAvatars ? readFileSync(process.env.QA_AVATAR_JPEG_ONE!) : null;
const avatarJpegTwo = qaAvatars ? readFileSync(process.env.QA_AVATAR_JPEG_TWO!) : null;

const recId = (n: number) => '73000000-0000-4000-8000-' + String(n).padStart(12, '0');
const recPeer = {
  display_name: 'Marina QA',
  avatar_url: peerAvatar,
  progression_badge: { highest_level_badge: 10, legacy_badge: true },
};
type FixtureRecommendation = {
  recommendation_id: string;
  direction: 'INCOMING' | 'OUTGOING';
  counterpart: {
    display_name: string;
    avatar_url: string | null;
    progression_badge: { highest_level_badge: number | null; legacy_badge: boolean } | null;
  };
  media_type: 'MOVIE' | 'TV';
  tmdb_id: number;
  title: string;
  poster_path: string | null;
  message: string | null;
  created_at: string;
  unread: boolean;
  response: string | null;
  responded_at: string | null;
};
const seededRec = (): FixtureRecommendation => ({
  recommendation_id: recId(1),
  direction: 'INCOMING',
  counterpart: recPeer,
  media_type: 'MOVIE',
  tmdb_id: 104,
  title: 'Entre estrelas',
  poster_path: '/film4.png',
  message: 'Acho que você vai gostar deste filme.',
  created_at: now,
  unread: true,
  response: null,
  responded_at: null,
});
let recommendations: FixtureRecommendation[] = [seededRec()];

const qaFriendships = process.env.QA_FRIENDSHIPS === 'true';
const qaFriendshipUsername = process.env.QA_FRIENDSHIPS_USERNAME === 'true';
let ownUsername: { username: string | null; can_change_at: string | null } = {
  username: null,
  can_change_at: null,
};
const outsideUsername = 'outsideqa';

const friendId = (n: number) => '74000000-0000-4000-8000-' + String(n).padStart(12, '0');
type FixtureFriend = {
  friendship_id: string;
  recipient_id: string;
  display_name: string;
  avatar_url: string | null;
  progression_badge: { highest_level_badge: number | null; legacy_badge: boolean } | null;
  created_at: string;
  view: 'FRIENDS' | 'INCOMING' | 'OUTGOING' | 'BLOCKED' | 'CANDIDATES' | 'HIDDEN';
};
function seedFriends(): FixtureFriend[] {
  return [
    ['João QA', 'FRIENDS'],
    ['Marina QA', 'INCOMING'],
    ['Clara QA', 'INCOMING'],
    ['Pedro QA', 'OUTGOING'],
    ['Lia QA', 'BLOCKED'],
    ['Ana QA', 'CANDIDATES'],
    ...(qaFriendshipUsername ? [['Rafael Fora QA', 'HIDDEN']] : []),
  ].map(([display_name, view], index) => ({
    friendship_id: friendId(index + 1),
    recipient_id: friendId(index + 101),
    display_name: display_name!,
    avatar_url: index === 0 || index === 5 ? peerAvatar : null,
    progression_badge:
      index === 1 || index === 6 ? { highest_level_badge: 10, legacy_badge: true } : null,
    created_at: now,
    view: view as FixtureFriend['view'],
  }));
}
let friendships = seedFriends();
const friendIdentity = (friend: FixtureFriend) => ({
  display_name: friend.display_name,
  avatar_url: friend.avatar_url,
  progression_badge: friend.progression_badge,
});

let qaTvUpstreamRequests = 0,
  qaTvSendAttempts = 0;

const qaCelebration = process.env.QA_BADGE_CELEBRATION === 'true';
let qaAcknowledgedLevel: number | null = null;
let qaAcknowledgedLegacy = false;
let qaAckCount = 0;
let qaFailAck = false;
const identityBadges = process.env.QA_IDENTITY_BADGES === 'true';
const badgeFixture = (highest_level_badge: number | null, legacy_badge: boolean) =>
  identityBadges ? { progression_badge: { highest_level_badge, legacy_badge } } : {};
const fixtureCount = Math.max(8, Math.min(120, Number(process.env.QA_MOVIE_COUNT) || 8));
const dashboardScenario = process.env.QA_DASHBOARD_SCENARIO || '';
const profileDelay = Math.max(0, Math.min(5000, Number(process.env.QA_PROFILE_DELAY_MS) || 0));
const pageDelay = Math.max(0, Math.min(5000, Number(process.env.QA_PAGE_DELAY_MS) || 0));
const summaryDelay = Math.max(0, Math.min(5000, Number(process.env.QA_SUMMARY_DELAY_MS) || 0));
const providerDelay = Math.max(0, Math.min(5000, Number(process.env.QA_PROVIDER_DELAY_MS) || 0));
const staticRequests = new Map<string, number>();
const realtimeRequests = new Map<string, number>();
const realtimeFixtures = process.env.QA_REALTIME_ONLY === 'true';
const creditsDelay = Math.max(0, Math.min(5000, Number(process.env.QA_CREDITS_DELAY_MS) || 0));
const ratingCount = Math.max(
  1,
  Math.min(50, Number(process.env.QA_RATING_COUNT) || (fixtureCount > 8 ? 2 : 1)),
);
const searchDelay = Math.max(0, Math.min(5000, Number(process.env.QA_SEARCH_DELAY_MS) || 0));
const genres = [
  { id: 1, name: 'Ficção científica', tmdb_id: 878 },
  { id: 2, name: 'Drama', tmdb_id: 18 },
  { id: 3, name: 'Aventura', tmdb_id: 12 },
];
if (fixtureCount > 8) {
  [
    'Ação',
    'Animação',
    'Comédia',
    'Crime',
    'Documentário',
    'Família',
    'Fantasia',
    'História',
    'Terror',
    'Música',
    'Mistério',
    'Romance',
    'Suspense',
    'Guerra',
    'Faroeste',
  ].forEach((name, index) => {
    genres.push({ id: index + 4, name, tmdb_id: index + 1000 });
  });
}
const titles = [
  'Além do horizonte',
  'A última órbita',
  'Dias de verão',
  'O silêncio da cidade',
  'Entre estrelas',
  'Maré alta',
  'Depois da meia-noite',
  'O mapa do amanhã',
];
if (process.env.QA_LONG_TITLES === 'true') {
  titles[0] = 'Sol';
  titles[1] =
    'Uma viagem extraordinariamente longa através das estrelas e das memórias que nunca esquecemos';
}
const movies = Array.from({ length: fixtureCount }, (_, i) => ({
  title: titles[i % titles.length]! + (i >= titles.length ? ` · ${i + 1}` : ''),
  i,
})).map(({ title, i }) => ({
  id: `movie-${i + 1}`,
  tmdb_id: 100 + i,
  imdb_id: `tt10000${i}`,
  portuguese_title: title,
  english_title: title,
  original_title: title,
  director: 'Direção de demonstração',
  url_image: `${origin}/poster/${i}`,
  portuguese_url_trailer: '',
  english_url_trailer: '',
  description:
    'Uma história sobre encontros, descobertas e os caminhos que escolhemos. Dados fictícios para validar a interface e os fluxos do MovieMux.',
  genres: [genres[i % genres.length]],
  release_date: '2025-06-15',
  runtime: 115 + i,
  notes: [
    {
      note: 8 + (i % 2),
      createdAt: now,
      updatedAt: now,
      user: { id: qaProgressAccount, name: 'Conta de demonstração' },
    },
  ],
  user_id: qaProgressAccount,
  user_name: 'Conta de demonstração',
  created_at: now,
  updated_at: now,
  show_notes: true,
  time_since_creation: i,
}));
for (const movie of movies) {
  for (let index = 1; index < ratingCount; index++) {
    movie.notes.push({
      note: index % 11,
      createdAt: now,
      updatedAt: now,
      user: { id: `qa-companion-${index}`, name: `Colega de sessão ${index}` },
    });
  }
}
// Optional visible badge examples for local QA; never changes the default fixture.
if (process.env.QA_SCORE_BADGES === 'true') {
  for (const [index, score] of [10, 9, 0].entries()) {
    for (const note of movies[index]!.notes) note.note = score;
  }
}
const user = {
  id: qaProgressAccount,
  name: 'Conta de demonstração',
  email: 'demo@moviemux.test',
  roles: ['ADM', 'USER'],
  created_at: now,
  updated_at: now,
  preferences: { notify: true },
  statistics: {
    ratings_given: 42,
    registered_movies: 18,
    display_time: 4200,
    average_rating_movies: 8.2,
    consecutive_failed_login_attempts: 0,
    last_login_at: now,
  },
};
const intersectionFixture = process.env.QA_WATCHLIST_INTERSECTION === 'true';
const lists = [
  {
    id: intersectionFixture ? 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' : 'list-1',
    name: 'Para o próximo fim de semana',
    shareable: true,
    movies_wishlists: movies
      .slice(0, process.env.QA_WATCHLIST_SUGGESTIONS === 'true' ? 100 : 4)
      .map((m, i) => ({
        tmdb_id: m.tmdb_id,
        title:
          process.env.QA_WATCHLIST_SUGGESTIONS === 'true'
            ? `Cinema de demonstração ${String(i + 1).padStart(3, '0')}${i === 0 ? ' Uma viagem extraordinariamente longa através das estrelas e das memórias que nunca esquecemos' : ''}`
            : m.portuguese_title,
        title_english:
          process.env.QA_WATCHLIST_SUGGESTIONS === 'true'
            ? `Fixture cinema ${String(i + 1).padStart(3, '0')}`
            : m.english_title,
        url_image: m.url_image,
        release_date: m.release_date,
      })),
    created_at: now,
    updated_at: now,
    user: { id: user.id, name: user.name },
  },
];
const watchlistFeedbackFixture = process.env.QA_WATCHLIST_FEEDBACK === 'true';
let watchlistFeedbackWrites = 0;
const watchlistFeedbackInitial = structuredClone(lists[0]!);
let invites = [{ code: 'MOVIEMUX-DEMO' }];
const token = (actor = user) =>
  `${Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: actor.email, id: actor.id, name: actor.name, aud: ['https://www.moviemux.com/api'], roles: actor.roles, exp: Math.floor(Date.now() / 1000) + 86400 })).toString('base64url')}.qa-fixture-not-a-real-signature`;
const QA_COLLECTION = '11111111-1111-4111-8111-111111111111';
const QA_REPEAT = '22222222-2222-4222-8222-222222222222';
const qaId = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const qaCollections = [
  {
    ranking_id: QA_COLLECTION,
    name: 'Cinema da galera',
    visibility: 'PRIVATE',
    admission: 'INVITATION',
    capabilities: [
      'READ',
      'RATE_OWN',
      'ADD_ENTRY',
      'REMOVE_ENTRY',
      'INVITE_MEMBER',
      'MANAGE_MEMBERS',
    ],
    can_share_open_link: false,
    can_manage_settings: true,
    can_leave: false,
  },
  {
    ranking_id: QA_REPEAT,
    name: 'Clube de filmes',
    visibility: 'PUBLIC',
    admission: 'OPEN',
    capabilities: [
      'READ',
      'RATE_OWN',
      'ADD_ENTRY',
      'REMOVE_ENTRY',
      'INVITE_MEMBER',
      'MANAGE_MEMBERS',
    ],
    can_share_open_link: true,
    can_manage_settings: true,
    can_leave: false,
  },
];
const quickAddFixture = process.env.QA_QUICK_COLLECTION_ADD === 'true';
const quickReadOnly = qaId(99101),
  quickArchived = qaId(99102),
  quickNoRate = qaId(99103);
const quickEntry = new Map<
  string,
  {
    entry: string;
    round: string;
    score: number | null;
    comment?: string | null;
    note: unknown;
    tmdb: number;
  }
>();
let quickAttaches = 0,
  quickRatings = 0,
  quickReveals = 0,
  quickWatchlistWrites = 0,
  quickFailedRating = false,
  quickExtraCollections = false;
if (quickAddFixture && lists[0]?.movies_wishlists[0])
  lists[0].movies_wishlists[0].url_image = '/film0.png';
const quickRows = [
  ...qaCollections.map((x) => ({ ...x, owned: true, archived: false })),
  {
    ...qaCollections[0]!,
    ranking_id: quickReadOnly,
    name: 'QA Somente leitura',
    capabilities: ['READ'],
    owned: false,
    archived: false,
  },
  {
    ...qaCollections[0]!,
    ranking_id: quickArchived,
    name: 'QA Arquivada',
    owned: true,
    archived: true,
  },
  {
    ...qaCollections[0]!,
    ranking_id: quickNoRate,
    name: 'QA Sem avaliar',
    capabilities: ['READ', 'ADD_ENTRY'],
    owned: false,
    archived: false,
  },
];
const quickExtraRows = Array.from({ length: 6 }, (_, index) => ({
  ...qaCollections[0]!,
  ranking_id: qaId(99110 + index),
  name:
    index === 5
      ? 'ZZ QA Coleção extra 06 com nome comprido para quebrar a linha e manter toda a linha visível'
      : `ZZ QA Coleção extra 0${index + 1}`,
  capabilities: ['READ', 'ADD_ENTRY'],
  owned: false,
  archived: false,
}));
// Detail-only fixtures for independent permission combinations; directory stays unchanged.
const membershipFixtures = process.env.QA_MEMBERSHIP_ONLY === 'true';
const initialShare = 'A'.repeat(43);
let shareToken = initialShare;
let shareGeneration = 0;
const memberAdmissions = new Set<string>();
const waiting = new Map<
  string,
  { request_id: string; display_name: string; requested_at: string }
>();
function resetMembershipFixture() {
  qaCollections[0]!.visibility = 'PRIVATE';
  qaCollections[0]!.admission = 'APPROVAL';
  qaCollections[0]!.can_share_open_link = false;
  qaCollections[1]!.visibility = 'PUBLIC';
  qaCollections[1]!.admission = 'OPEN';
  shareToken = initialShare;
  shareGeneration = 0;
  memberAdmissions.clear();
  waiting.clear();
  waiting.set('alex@ssr.test', {
    request_id: qaId(8100),
    display_name: 'Alex · demonstração',
    ...badgeFixture(90, true),
    ...scopedAvatar,
    requested_at: now,
  });
}
if (membershipFixtures) resetMembershipFixture();
const qaFabCollections = [
  {
    ranking_id: '33333333-3333-4333-8333-333333333333',
    capabilities: ['READ'],
    can_manage_settings: false,
  },
  {
    ranking_id: '44444444-4444-4444-8444-444444444444',
    capabilities: ['READ', 'ADD_ENTRY'],
    can_manage_settings: false,
  },
  {
    ranking_id: '55555555-5555-4555-8555-555555555555',
    capabilities: ['READ'],
    can_manage_settings: true,
  },
  { ranking_id: '66666666-6666-4666-8666-666666666666', capabilities: ['READ', 'ADD_ENTRY'] },
].map((proof) => ({
  name: 'Permissões de demonstração',
  visibility: 'PRIVATE',
  admission: 'INVITATION',
  can_share_open_link: false,
  can_leave: false,
  ...proof,
}));
const qaCards = movies.map((m, i) => ({
  entry_id: qaId(i + 100),
  movie_id: qaId(i + 300),
  tmdb_id: m.tmdb_id,
  original_title: m.original_title,
  english_title: m.english_title,
  portuguese_title: m.portuguese_title,
  url_image: `/film${i}.png`,
  release_date: m.release_date,
  runtime: m.runtime,
  created_at: new Date(Date.now() - i * 86400000).toISOString(),
  rating_total: String(27 + (i % 3)),
  rating_votes: '3',
  partial: false,
  round_count: 1,
}));
let qaPreferred: string | null = QA_COLLECTION;
const scores = new Map<string, number>();
const ratingComments = new Map<string, string | null>();
const collectionDialogFixture = process.env.QA_COLLECTION_ADD_DIALOG === 'true';
const collectionAddFixture =
  process.env.QA_COLLECTION_ADD_REFRESH === 'true' || collectionDialogFixture;
const collectionAddCard = {
  ...qaCards[0]!,
  movie_id: qaId(99002),
  entry_id: qaId(99001),
  tmdb_id: 99002,
  portuguese_title: 'QA Reconciled Film',
  english_title: 'QA Reconciled Film',
  original_title: 'QA Reconciled Film',
  created_at: '2026-12-01T22:00:00Z',
};
const collectionDialogProviderCard = {
  ...collectionAddCard,
  movie_id: qaId(99006),
  entry_id: qaId(99005),
  tmdb_id: 99001,
  portuguese_title: 'Sol — uma nova aventura',
  english_title: 'Sol — uma nova aventura',
  original_title: 'Sol — uma nova aventura',
};
let collectionDialogProviderConfirmed = false;
let collectionAddConfirmed = false;
let collectionAddWrites = 0;
let collectionAddStaleReads = 0;
const entryDescriptions = new Map<string, string | null>();
const revealFixtures = process.env.QA_CAST_ONLY === 'true';
const revealedRounds = new Set<string>();
const hiddenFixture = (i: number, number: number) =>
  revealFixtures && i >= 1 && i <= 12 && !revealedRounds.has(qaId(i * 3 + 500 + number));
const qaRound = (i: number, number = 1) => ({
  round_id: qaId(i * 3 + 500 + number),
  number,
  description: number === 2 ? 'Reassistindo com os amigos' : null,
  created_at: now,
  updated_at: null,
  revealed: !hiddenFixture(i, number),
  can_reveal: hiddenFixture(i, number),
});
function ownScore(i: number, roundId: string) {
  return scores.get(roundId) ?? 8 + (Math.max(0, i) % 3);
}
function fixtureAggregate(i: number, repeat: boolean) {
  const rounds = (repeat ? [qaRound(i), qaRound(i, 2)] : [qaRound(i)]).filter((r) => r.revealed);
  return {
    total: rounds.reduce((sum, r) => sum + 19 + ownScore(i, r.round_id), 0),
    votes: rounds.length * 3,
  };
}
const xpEventsFixture = process.env.QA_XP_EVENTS === 'true';
const xpEvents = [
  {
    id: '2aeb1323-b35d-476a-a37a-3fdffa8e20d2',
    title: 'Festival de teste',
    starts_at: new Date(Date.now() - 3_600_000).toISOString(),
    ends_at: new Date(Date.now() + 3_600_000).toISOString(),
    canceled_at: null as string | null,
  },
];
const server = createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', req.headers.origin || '*');
  res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }
  const url = new URL(req.url || '/', origin);
  const path = url.pathname;
  if (collectionAddFixture && path === '/qa/collection-add/reset' && req.method === 'POST') {
    collectionAddConfirmed = false;
    collectionDialogProviderConfirmed = false;
    collectionAddWrites = collectionAddStaleReads = 0;
    res.writeHead(204);
    res.end();
    return;
  }
  if (qaAvatars && path === '/qa/avatar/reset' && req.method === 'POST') {
    ownAvatar = null;
    ownAvatarCrop = null;
    avatarVersion = 1;
    avatarCalls = avatarWrites = 0;
    res.writeHead(204);
    res.end();
    return;
  }
  if (
    watchlistFeedbackFixture &&
    path === '/qa/watchlist-feedback/reset' &&
    req.method === 'POST'
  ) {
    lists.splice(0, lists.length, structuredClone(watchlistFeedbackInitial));
    watchlistFeedbackWrites = 0;
    res.writeHead(204);
    res.end();
    return;
  }
  if (collectionAddFixture && path === '/qa/collection-add/metrics' && req.method === 'GET') {
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        writes: collectionAddWrites,
        staleReads: collectionAddStaleReads,
        confirmed: collectionAddConfirmed,
      }),
    );
    return;
  }
  if (
    watchlistFeedbackFixture &&
    path === '/qa/watchlist-feedback/metrics' &&
    req.method === 'GET'
  ) {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ writes: watchlistFeedbackWrites }));
    return;
  }
  if (qaAvatars && path === '/qa/avatar/metrics' && req.method === 'GET') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ calls: avatarCalls, writes: avatarWrites }));
    return;
  }
  if (qaAvatars && (path === '/user/avatar' || path.startsWith('/avatars/'))) {
    avatarCalls++;
    const json = (status: number, value: unknown) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Cache-Control', 'no-store, private');
      res.end(JSON.stringify(value));
    };
    if (!req.headers.authorization?.startsWith('Bearer ')) return json(401, {});
    if (path === '/user/avatar' && req.method === 'GET')
      return json(200, { enabled: true, avatar_url: ownAvatar });
    if (path === '/user/avatar' && req.method === 'PUT') {
      const chunks: Buffer[] = [];
      for await (const chunk of req)
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      const original = Buffer.concat(chunks);
      if (original.length > 1_000_000) return json(413, { code: 'avatar.too_large' });
      if (
        !original.length ||
        !['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif', 'image/bmp'].includes(
          String(req.headers['content-type']),
        )
      )
        return json(400, { code: 'avatar.invalid_image' });
      avatarWrites++;
      ownAvatarCrop = process.env.QA_AVATAR_CROP === 'true' ? original : null;
      ownAvatar = avatarId(++avatarVersion);
      return json(200, { enabled: true, avatar_url: ownAvatar });
    }
    if (path === '/user/avatar' && req.method === 'DELETE') {
      avatarWrites++;
      ownAvatar = null;
      ownAvatarCrop = null;
      return json(200, { enabled: true, avatar_url: null });
    }
    if (req.method === 'GET' && (path === ownAvatar || path === peerAvatar)) {
      const bytes =
        path === ownAvatar && ownAvatarCrop
          ? ownAvatarCrop
          : path === peerAvatar || avatarVersion % 2 === 0
            ? avatarJpegOne
            : avatarJpegTwo;
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'no-store, private');
      res.end(bytes);
      return;
    }
    return json(404, {});
  }

  if (qaRecommendations && (path === '/tv' || path.startsWith('/tv/'))) qaTvUpstreamRequests++;
  if (
    realtimeFixtures &&
    req.method === 'GET' &&
    (path.startsWith('/rankings/') || path.startsWith('/movies/collections/'))
  )
    realtimeRequests.set(path, (realtimeRequests.get(path) || 0) + 1);
  if (realtimeFixtures && path === '/qa/realtime-metrics' && req.method === 'GET') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(Object.fromEntries(realtimeRequests)));
    return;
  }
  if (
    req.method === 'GET' &&
    pageDelay &&
    (/^\/movie\/movie-\d+$/.test(path) ||
      path === '/user' ||
      path.startsWith('/user/wishlist') ||
      path === '/statistic/movies')
  )
    await new Promise((resolve) => setTimeout(resolve, pageDelay));
  if (path === '/qa/static-metrics' && req.method === 'GET') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ requests: Object.fromEntries(staticRequests) }));
    return;
  }
  if (req.method === 'GET' && (path.startsWith('/movie/tmdb') || path === '/movie/genres')) {
    const key = `${path}${url.search}`;
    staticRequests.set(key, (staticRequests.get(key) || 0) + 1);
  }
  if (/^\/t\/p\/(?:w\d+|original)\/person\d+\.png$/.test(path)) {
    const i = Number(/person(\d+)\.png$/.exec(path)?.[1] || 0);
    const color = ['#47717b', '#633a50', '#bd783b', '#343c5c'][i % 4];
    res.setHeader('Content-Type', 'image/svg+xml');
    res.end(
      `<svg xmlns="http://www.w3.org/2000/svg" width="185" height="278" viewBox="0 0 185 278"><rect width="185" height="278" fill="${color}"/><circle cx="92.5" cy="91" r="45" fill="#e0b99b"/><path d="M12 278v-30q0-96 80-96t80 96v30Z" fill="#172437"/><path d="M46 89q0-58 47-58 50 0 50 57-30-26-47-26-20 25-50 27Z" fill="#293042"/></svg>`,
    );
    return;
  }
  if (/^\/t\/p\/(?:w\d+|original)\/backdrop\.png$/.test(path)) {
    res.setHeader('Content-Type', 'image/svg+xml');
    res.end(
      '<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="720" viewBox="0 0 1280 720"><defs><linearGradient id="sky" x2="1" y2="1"><stop stop-color="#547fb0"/><stop offset="1" stop-color="#111524"/></linearGradient></defs><rect width="1280" height="720" fill="url(#sky)"/><circle cx="970" cy="200" r="125" fill="#eee2b5" opacity=".6"/><path d="M0 650L450 280 675 575 950 425 1280 650V720H0Z" fill="#101d35"/><path d="M0 720L160 480 700 670 1130 410 1280 620V720Z" fill="#080e1c"/></svg>',
    );
    return;
  }
  if (/\/poster\/\d+$/.test(path) || /\/t\/p\/(?:w\d+|original)\/film\d+\.png$/.test(path)) {
    const index =
      Number(/film(\d+)\.png$/.exec(path)?.[1] || path.split('/').at(-1)) % titles.length;
    const colors = [
      '#234967',
      '#633a50',
      '#bd783b',
      '#343c5c',
      '#306459',
      '#47717b',
      '#40334f',
      '#755a37',
    ];
    res.setHeader('Content-Type', 'image/svg+xml');
    res.end(
      `<svg xmlns="http://www.w3.org/2000/svg" width="500" height="750" viewBox="0 0 500 750"><defs><linearGradient id="g" x2="1" y2="1"><stop stop-color="${colors[index]}"/><stop offset="1" stop-color="#0b101c"/></linearGradient></defs><rect width="500" height="750" fill="url(#g)"/><circle cx="${140 + index * 20}" cy="280" r="145" fill="#ffffff12"/><path d="M0 650L230 340 500 600V750H0Z" fill="#0005"/><path d="M0 700L350 420 500 560V750H0Z" fill="#0004"/><text x="40" y="70" fill="#fff8" font-family="sans-serif" font-size="14" letter-spacing="5">MOVIEMUX · DEMONSTRAÇÃO</text><text x="40" y="580" fill="white" font-family="sans-serif" font-weight="bold" font-size="32">${titles[index]}</text><text x="40" y="625" fill="#fff9" font-family="sans-serif" font-size="17">Uma história para guardar.</text><text x="40" y="700" fill="#00f6ff" font-family="sans-serif" font-size="14" letter-spacing="4">2025 · CINEMA</text></svg>`,
    );
    return;
  }
  let raw = '';
  for await (const chunk of req) raw += chunk;
  let body: Record<string, unknown> = {};
  if (raw) {
    try {
      body = JSON.parse(raw);
    } catch {
      body = Object.fromEntries(new URLSearchParams(raw));
    }
  }
  if (quickAddFixture) {
    const send = (status: number, data?: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(data === undefined ? undefined : JSON.stringify(data));
    };
    if (path === '/qa/quick-collection/reset' && req.method === 'POST') {
      quickEntry.clear();
      quickAttaches = quickRatings = quickReveals = quickWatchlistWrites = 0;
      quickFailedRating = false;
      quickExtraCollections = false;
      return send(204);
    }
    if (path === '/qa/quick-collection/extra' && req.method === 'POST') {
      quickExtraCollections = body.enabled === true;
      return send(204);
    }
    if (path === '/qa/quick-collection/metrics' && req.method === 'GET') {
      return send(200, {
        attaches: quickAttaches,
        ratings: quickRatings,
        reveals: quickReveals,
        watchlistWrites: quickWatchlistWrites,
        entries: [...quickEntry.values()],
      });
    }
    if (
      path.startsWith('/user/wishlist') &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method ?? '')
    )
      quickWatchlistWrites++;
    const logical = path.replace(/^\/movies\/collections/, '/rankings');
    const parts = logical.split('/').filter(Boolean);
    const activeQuickRows = quickExtraCollections ? [...quickRows, ...quickExtraRows] : quickRows;
    if (logical === '/rankings' && req.method === 'GET')
      return send(200, { items: activeQuickRows, next_cursor: null });
    const rank = activeQuickRows.find((row) => row.ranking_id === parts[1]);
    if (parts[0] === 'rankings' && rank) {
      if (parts.length === 2 && req.method === 'GET') return send(200, rank);
      if (parts[2] === 'entries' && parts[3] === 'catalog' && parts[4] === 'search') {
        const local = movies[0]!;
        const match = [local.portuguese_title, local.original_title].some((title) =>
          title.toLocaleLowerCase().includes(String(body.query).toLocaleLowerCase()),
        );
        const prior = quickEntry.get(rank.ranking_id + ':100');
        return send(200, {
          items: match
            ? [
                {
                  movie_id: qaId(99200),
                  title: local.portuguese_title,
                  release_date: local.release_date,
                  poster_path: '/film0.png',
                  already_added: !!prior,
                  entry_id: prior?.entry ?? null,
                  tmdb_id: 100,
                },
              ]
            : [],
          page: Number(body.page),
          has_more: false,
        });
      }
      if (
        parts[2] === 'entries' &&
        parts.length === 4 &&
        req.method === 'POST' &&
        ['catalog', 'tmdb'].includes(parts[3] ?? '')
      ) {
        quickAttaches++;
        const movie = parts[3] === 'catalog' ? 100 : Number(body.tmdb_id);
        const key = rank.ranking_id + ':' + movie;
        const prior = quickEntry.get(key);
        if (prior) return send(200, { entry_id: prior.entry });
        const entry = {
          entry: qaId(99300 + quickEntry.size),
          round: qaId(99400 + quickEntry.size),
          score: null,
          note: body.entry_description ?? null,
          tmdb: movie,
        };
        quickEntry.set(key, entry);
        return send(201, { entry_id: entry.entry });
      }
      const matching = [...quickEntry.entries()].find(
        ([key, value]) =>
          key.startsWith(rank.ranking_id + ':') &&
          (value.entry === parts[3] || value.round === parts[3] || value.round === parts[5]),
      );
      const existing = matching?.[1];
      if (existing && parts[2] === 'entries' && parts[4] === 'rounds') {
        if (parts.length === 5 && req.method === 'GET')
          return send(200, {
            items: [
              {
                round_id: existing.round,
                number: 1,
                description: null,
                created_at: now,
                updated_at: null,
                revealed: false,
              },
            ],
            next_cursor: null,
          });
        if (parts[6] === 'reviews' && parts[7] === 'me')
          return send(200, {
            round_id: existing.round,
            present: existing.score !== null,
            score: existing.score,
            comment: existing.comment ?? null,
            recoverable_until: null,
          });
        if (parts[6] === 'reveal') quickReveals++;
      }
      if (existing && parts[2] === 'rounds' && parts[4] === 'rating' && parts[5] === 'me') {
        if (req.method === 'POST') {
          quickRatings++;
          if (existing.tmdb === 101 && !quickFailedRating) {
            quickFailedRating = true;
            return send(503, { message: 'Synthetic rejected score' });
          }
          if (existing.score !== null) return send(409, { code: 'rating.already_exists' });
          existing.score = Number(body.score);
          existing.comment = typeof body.comment === 'string' ? body.comment : null;
          return send(201, {
            round_id: existing.round,
            score: existing.score,
            comment: existing.comment,
          });
        }
        return send(200, {
          round_id: existing.round,
          score: existing.score,
          comment: existing.comment ?? null,
        });
      }
    }
  }
  if (path === '/qa/recommendations/reset' && qaRecommendations && req.method === 'POST') {
    recommendations = [seededRec()];
    qaTvUpstreamRequests = qaTvSendAttempts = 0;
    for (const list of lists)
      list.movies_wishlists = list.movies_wishlists.filter((item) => item.tmdb_id !== 104);
    res.writeHead(204);
    res.end();
    return;
  }
  if (qaRecommendations && path === '/qa/recommendations/tv-metrics' && req.method === 'GET') {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ tvRequests: qaTvUpstreamRequests, tvSends: qaTvSendAttempts }));
    return;
  }
  if (
    qaRecommendations &&
    path === '/qa/recommendations/seed-tv-history' &&
    req.method === 'POST'
  ) {
    recommendations = [
      {
        ...seededRec(),
        recommendation_id: recId(3),
        media_type: 'TV',
        tmdb_id: 123,
        title: 'Série de arquivo QA',
        poster_path: null,
        message: 'Recomendação histórica.',
      },
    ];
    res.writeHead(204);
    res.end();
    return;
  }
  if (qaFriendships && path === '/qa/friendships/reset' && req.method === 'POST') {
    friendships = seedFriends();
    ownUsername = { username: null, can_change_at: null };
    recommendations = [seededRec()];
    res.writeHead(204).end();
    return;
  }
  // Own unset handle is also returned for existing profile QA contexts,
  // without enabling any synthetic discovery or mutation outside this fixture.
  if (
    path === '/friendships/username/me' ||
    (qaFriendshipUsername &&
      ['/friendships/lookup', '/friendships/requests/by-username'].includes(path))
  ) {
    const send = (status: number, value?: unknown) => {
      res.statusCode = status;
      res.setHeader('content-type', 'application/json');
      res.end(value === undefined ? undefined : JSON.stringify(value));
    };
    if (!req.headers.authorization?.startsWith('Bearer ')) return send(401, {});
    if (path === '/friendships/username/me' && req.method === 'GET') return send(200, ownUsername);
    if (!qaFriendshipUsername) return send(404, {});
    const username = typeof body.username === 'string' ? body.username : '';
    if (!/^[a-z0-9][a-z0-9_.]{1,28}[a-z0-9]$/.test(username)) return send(400, {});
    if (path === '/friendships/username/me' && req.method === 'PUT') {
      if (username === ownUsername.username) return send(200, ownUsername);
      if (username === outsideUsername || ownUsername.can_change_at) return send(409, {});
      ownUsername = { username, can_change_at: new Date(Date.now() + 30 * 86400000).toISOString() };
      return send(200, ownUsername);
    }
    const outside = friendships.find((friend) => friend.display_name === 'Rafael Fora QA');
    if (username !== outsideUsername || !outside || req.method !== 'POST') return send(404, {});
    if (path === '/friendships/lookup' && outside.view === 'HIDDEN')
      return send(200, { username, ...friendIdentity(outside) });
    if (path === '/friendships/requests/by-username' && outside.view === 'OUTGOING')
      return send(200, { friendship_id: outside.friendship_id });
    if (path === '/friendships/requests/by-username' && outside.view === 'HIDDEN') {
      outside.view = 'OUTGOING';
      return send(201, { friendship_id: outside.friendship_id });
    }
    return send(404, {});
  }
  if (qaFriendships && path.startsWith('/friendships')) {
    const send = (status: number, value?: unknown) => {
      res.statusCode = status;
      res.setHeader('content-type', 'application/json');
      res.end(value === undefined ? undefined : JSON.stringify(value));
    };
    if (!req.headers.authorization?.startsWith('Bearer ')) return send(401, {});
    if (path === '/friendships/candidates' && req.method === 'GET') {
      return send(200, {
        items: friendships
          .filter((friend) => friend.view === 'CANDIDATES')
          .map((friend) => ({ recipient_id: friend.recipient_id, ...friendIdentity(friend) })),
        next_cursor: null,
      });
    }
    if (path === '/friendships' && req.method === 'GET') {
      const view = url.searchParams.get('view');
      return send(200, {
        items: friendships
          .filter((friend) => friend.view === view)
          .map((friend) => ({
            friendship_id: friend.friendship_id,
            ...friendIdentity(friend),
            created_at: friend.created_at,
          })),
        next_cursor: null,
      });
    }
    if (path === '/friendships/requests' && req.method === 'POST') {
      const friend = friendships.find((friend) => friend.recipient_id === body.recipient_id);
      if (!friend) return send(404, {});
      if (friend.view === 'OUTGOING') return send(200, { friendship_id: friend.friendship_id });
      if (friend.view !== 'CANDIDATES') return send(409, {});
      friend.view = 'OUTGOING';
      return send(201, { friendship_id: friend.friendship_id });
    }
    const action = /^\/friendships\/([^/]+)\/(accept|decline|remove|block|unblock)$/.exec(path);
    const friend = action && friendships.find((friend) => friend.friendship_id === action[1]);
    if (!friend || req.method !== 'POST') return send(404, {});
    if ((action?.[2] === 'accept' || action?.[2] === 'decline') && friend.view === 'INCOMING') {
      friend.view = action[2] === 'accept' ? 'FRIENDS' : 'HIDDEN';
    } else if (action?.[2] === 'remove' && ['FRIENDS', 'OUTGOING'].includes(friend.view)) {
      friend.view = 'HIDDEN';
    } else if (
      action?.[2] === 'block' &&
      ['FRIENDS', 'INCOMING', 'OUTGOING'].includes(friend.view)
    ) {
      friend.view = 'BLOCKED';
    } else if (action?.[2] === 'unblock' && friend.view === 'BLOCKED') {
      friend.view = 'HIDDEN';
    } else return send(409, {});
    return send(204);
  }
  if (path.startsWith('/recommendations')) {
    const send = (status: number, value?: unknown) => {
      res.statusCode = status;
      res.setHeader('content-type', 'application/json');
      res.end(value === undefined ? undefined : JSON.stringify(value));
    };
    if (!req.headers.authorization?.startsWith('Bearer ')) return send(401, {});
    if (path === '/recommendations/unread-count' && req.method === 'GET')
      return send(200, {
        count: qaRecommendations ? recommendations.filter((r) => r.unread).length : 0,
      });
    if (!qaRecommendations) return send(404, {});
    if (path === '/recommendations/recipients' && req.method === 'GET')
      return send(200, {
        items: qaFriendships
          ? friendships
              .filter((friend) => friend.view === 'FRIENDS')
              .map((friend) => ({ recipient_id: friend.friendship_id, ...friendIdentity(friend) }))
          : [{ recipient_id: recId(2), ...recPeer }],
        next_cursor: null,
      });
    if (path === '/recommendations' && req.method === 'GET')
      return send(200, {
        items: recommendations.filter((r) => r.direction === url.searchParams.get('direction')),
        next_cursor: null,
      });
    if (path === '/recommendations' && req.method === 'POST') {
      if (body.media_type === 'TV') qaTvSendAttempts++;
      const friend = qaFriendships
        ? friendships.find(
            (item) => item.view === 'FRIENDS' && item.friendship_id === body.recipient_id,
          )
        : undefined;
      if (qaFriendships ? !friend : body.recipient_id !== recId(2)) return send(404, {});
      const item: FixtureRecommendation = {
        recommendation_id: recId(recommendations.length + 10),
        direction: 'OUTGOING',
        counterpart: friend ? friendIdentity(friend) : recPeer,
        media_type: body.media_type as 'MOVIE' | 'TV',
        tmdb_id: Number(body.tmdb_id),
        title: String(body.title),
        poster_path: body.poster_path as string | null,
        message: body.message as string | null,
        created_at: now,
        unread: false,
        response: null,
        responded_at: null,
      };
      recommendations.unshift(item);
      return send(201, item);
    }
    const action = /^\/recommendations\/([^/]+)\/(read|respond)$/.exec(path);
    const item = action && recommendations.find((r) => r.recommendation_id === action[1]);
    if (!item || req.method !== 'POST') return send(404, {});
    if (action?.[2] === 'read') {
      item.unread = false;
      return send(204);
    }
    if (item.direction !== 'INCOMING') return send(404, {});
    if (
      qaFriendships &&
      !friendships.some(
        (friend) =>
          friend.view === 'FRIENDS' && friend.display_name === item.counterpart.display_name,
      )
    )
      return send(404, {});
    item.response = String(body.response);
    item.responded_at = now;
    item.unread = false;
    return send(200, item);
  }
  if (membershipFixtures) {
    const respond = (status: number, data?: unknown) => {
      res.statusCode = status;
      res.setHeader('Content-Type', 'application/json');
      res.end(data === undefined ? undefined : JSON.stringify(data));
    };
    if (path === '/__qa/membership/reset' && req.method === 'POST') {
      resetMembershipFixture();
      return respond(204);
    }
    const owner = qaCollections[0]!;
    let actor = '';
    try {
      const jwt = String(req.headers.authorization || '').replace(/^Bearer /i, '');
      actor = JSON.parse(Buffer.from(jwt.split('.')[1] || '', 'base64url').toString()).sub || '';
    } catch {
      /* anonymous fixture request */
    }
    const sharedHeader =
      req.headers['x-moviemux-share'] === shareToken && owner.visibility === 'UNLISTED';
    const pubRoot = '/public/movies/collections';
    if (path === pubRoot) {
      const q = String(url.searchParams.get('q') || '').toLowerCase();
      return respond(200, {
        items: qaCollections
          .filter((x) => x.visibility === 'PUBLIC' && x.name.toLowerCase().includes(q))
          .map((x) => ({ ranking_id: x.ranking_id, ranking_name: x.name })),
        next_cursor: null,
      });
    }
    if (path.startsWith(pubRoot + '/')) {
      const parts = path.slice(pubRoot.length + 1).split('/');
      const current =
        parts[0] === 'shared' && sharedHeader
          ? owner
          : qaCollections.find((x) => x.ranking_id === parts[0] && x.visibility === 'PUBLIC');
      if (!current) return respond(404, { code: 'ranking.not_found' });
      if (parts[1] === 'entries')
        return respond(200, {
          items: qaCards
            .slice(0, 5)
            .map((x) => ({ entry_id: x.entry_id, title: x.portuguese_title, total: 27, votes: 3 })),
          next_cursor: null,
        });
      return respond(200, { ranking_id: current.ranking_id, ranking_name: current.name });
    }
    const root = '/movies/collections/';
    if (path.startsWith(root)) {
      const parts = path.slice(root.length).split('/');
      const current =
        parts[0] === 'shared' && sharedHeader
          ? owner
          : qaCollections.find((x) => x.ranking_id === parts[0]);
      if (current) {
        const ownerActor = actor === 'demo@moviemux.test';
        const membershipKey = current.ranking_id + ':' + actor;
        const member = ownerActor || memberAdmissions.has(membershipKey);
        const pending = current === owner && waiting.has(actor);
        const allowed =
          member ||
          parts[0] === 'shared' ||
          (current.visibility !== 'UNLISTED' && current.admission !== 'INVITATION');
        if (parts[1] === 'admission' && req.method === 'GET')
          return allowed
            ? respond(200, {
                admission: current.admission,
                state: member ? 'MEMBER' : pending ? 'PENDING' : 'NONE',
              })
            : respond(404, { code: 'ranking.not_found' });
        if (parts[1] === 'waitlist' && parts.length === 2 && req.method === 'POST') {
          if (!allowed || current.admission !== 'APPROVAL')
            return respond(404, { code: 'ranking.not_found' });
          if (!waiting.has(actor))
            waiting.set(actor, {
              request_id: qaId(8110 + waiting.size),
              display_name: 'Visitante · demonstração',
              ...badgeFixture(20, false),
              requested_at: now,
            });
          return respond(202);
        }
        if (parts[1] === 'join' && req.method === 'POST') {
          if (!allowed || current.admission !== 'OPEN')
            return respond(404, { code: 'ranking.not_found' });
          memberAdmissions.add(membershipKey);
          waiting.delete(actor);
          return respond(204);
        }
        if (parts[1] === 'settings' && parts[2] === 'admission') {
          if (!ownerActor) return respond(404, { code: 'ranking.not_found' });
          if (req.method === 'PUT') {
            current.admission = String(body.admission);
            current.can_share_open_link = current.admission === 'OPEN';
          }
          return respond(200, {
            admission: current.admission,
            pending_count: current === owner ? waiting.size : 0,
          });
        }
        if (parts[1] === 'waitlist' && req.method === 'GET')
          return ownerActor
            ? respond(200, current === owner ? [...waiting.values()] : [])
            : respond(404, { code: 'ranking.not_found' });
        if (parts[1] === 'waitlist' && parts.length === 4 && req.method === 'POST') {
          if (!ownerActor) return respond(404, { code: 'ranking.not_found' });
          const row = [...waiting].find(([, x]) => x.request_id === parts[2]);
          if (!row) return respond(404, { code: 'ranking.not_found' });
          if (parts[3] === 'approve') memberAdmissions.add(current.ranking_id + ':' + row[0]);
          waiting.delete(row[0]);
          return respond(204);
        }
        if (parts[1] === 'settings' && parts[2] === 'visibility' && ownerActor) {
          if (req.method === 'PUT') current.visibility = String(body.visibility);
          return respond(200, { visibility: current.visibility });
        }
        if (
          parts[1] === 'settings' &&
          parts[2] === 'share' &&
          ownerActor &&
          current.visibility === 'UNLISTED'
        ) {
          if (req.method === 'POST' && parts[3] === 'rotate')
            shareToken = String.fromCharCode(66 + (shareGeneration++ % 20)).repeat(42) + 'A';
          return respond(200, { token: shareToken });
        }
        if (
          parts[1] === 'invitations' &&
          parts[2] === 'email' &&
          req.method === 'POST' &&
          ownerActor
        )
          return current.admission === 'INVITATION'
            ? respond(202)
            : respond(404, { code: 'ranking.not_found' });
        if (parts.length === 1 && !member) return respond(404, { code: 'ranking.not_found' });
        if (parts.length === 1 && !ownerActor)
          return respond(200, {
            ...current,
            capabilities: ['READ'],
            can_manage_settings: false,
            can_share_open_link: false,
            can_leave: true,
          });
        if (parts[1] === 'access')
          return member
            ? respond(200, { ranking_id: current.ranking_id, capabilities: ['READ'] })
            : respond(404, { code: 'ranking.not_found' });
      } else if (parts[0] === 'shared') return respond(404, { code: 'ranking.not_found' });
    }
  }
  if (realtimeFixtures && path === '/qa/realtime-score' && req.method === 'POST') {
    const score = Number(body.score);
    if (!Number.isInteger(score) || score < 0 || score > 10) {
      res.statusCode = 400;
      res.end();
      return;
    }
    scores.set(qaId(501), score);
    res.statusCode = 204;
    res.end();
    return;
  }
  let data: unknown = {};
  if (xpEventsFixture && path === '/progression/events/active' && req.method === 'GET') {
    data = {
      event:
        xpEvents.find(
          (event) =>
            Date.parse(event.starts_at) <= Date.now() &&
            Date.parse(event.ends_at) > Date.now() &&
            !event.canceled_at,
        ) ?? null,
    };
  } else if (xpEventsFixture && path === '/progression/events' && req.method === 'GET') {
    data = xpEvents;
  } else if (xpEventsFixture && path === '/progression/events' && req.method === 'POST') {
    const event = {
      id: crypto.randomUUID(),
      title: String(body.title),
      starts_at: String(body.starts_at),
      ends_at: String(body.ends_at),
      canceled_at: null,
    };
    xpEvents.push(event);
    res.statusCode = 201;
    data = event;
  } else if (
    xpEventsFixture &&
    path.startsWith('/progression/events/') &&
    req.method === 'DELETE'
  ) {
    const event = xpEvents.find((candidate) => candidate.id === path.split('/').at(-1));
    if (event) event.canceled_at = new Date().toISOString();
    res.writeHead(event ? 204 : 404);
    res.end();
    return;
  } else if (path === '/qa/progression-metrics') {
    data = {
      navigation_count: qaNavigationCount,
      ...(qaCelebration
        ? {
            acknowledgement_count: qaAckCount,
            acknowledged_level_badge: qaAcknowledgedLevel,
            acknowledged_legacy_badge: qaAcknowledgedLegacy,
          }
        : {}),
    };
  } else if (qaCelebration && path === '/qa/badge-celebration-state' && req.method === 'POST') {
    if (typeof body.level === 'number' && Number.isSafeInteger(body.level) && body.level >= 1)
      qaProgressLevel = body.level;
    if (typeof body.legacy === 'boolean') qaLegacy.set(qaProgressAccount, body.legacy);
    if (body.reset === true) {
      qaAcknowledgedLevel = null;
      qaAcknowledgedLegacy = false;
      qaAckCount = 0;
    }
    if (typeof body.fail_ack === 'boolean') qaFailAck = body.fail_ack;
    res.statusCode = 204;
    res.end();
    return;
  } else if (
    path === '/progression/me' ||
    path === '/progression/me/navigation' ||
    (qaCelebration && path === '/progression/me/badges/acknowledge')
  ) {
    if (path.endsWith('/navigation') && req.method === 'POST') qaNavigationCount += 1;
    if (path.endsWith('/acknowledge') && req.method === 'POST') {
      qaAckCount += 1;
      if (qaFailAck) {
        qaFailAck = false;
        res.statusCode = 503;
        res.end();
        return;
      }
      if (
        typeof body.highest_level_badge === 'number' &&
        qaProgressMilestones.includes(body.highest_level_badge) &&
        body.highest_level_badge <= qaProgressLevel
      ) {
        qaAcknowledgedLevel = Math.max(qaAcknowledgedLevel ?? 0, body.highest_level_badge);
      }
      if (body.legacy_badge === true && qaLegacy.get(qaProgressAccount))
        qaAcknowledgedLegacy = true;
    }
    data = {
      policy_version: 'xp-v1',
      level: qaProgressLevel,
      total_xp: String(qaProgressLevel * 130) + '.7',
      xp_into_level: '63.5',
      xp_to_next_level: '36.5',
      highest_level_badge:
        [...qaProgressMilestones].reverse().find((value) => value <= qaProgressLevel) ?? null,
      legacy_badge: qaLegacy.get(qaProgressAccount) === true,
      ...(qaCelebration
        ? {
            acknowledged_level_badge: qaAcknowledgedLevel,
            acknowledged_legacy_badge: qaAcknowledgedLegacy,
          }
        : {}),
    };
  } else if (/^\/progression\/admin\/accounts\/[^/]+\/legacy-badge$/.test(path)) {
    const id = path.split('/')[4]!;
    if (req.method === 'PUT' && typeof body.granted === 'boolean') {
      qaLegacy.set(id, body.granted);
      res.statusCode = 204;
      res.end();
      return;
    }
    data = { granted: qaLegacy.get(id) === true };
  } else if (path === '/login')
    data = {
      access_token: token(
        typeof body.email === 'string' && body.email.endsWith('@ssr.test')
          ? {
              ...user,
              id: body.email,
              email: body.email,
              name: body.email.split('@')[0]!,
              roles: body.email.startsWith('Admin') ? ['ADM', 'USER'] : ['USER'],
            }
          : user,
      ),
      expires: new Date(Date.now() + 86400000).toISOString(),
    };
  else if (path === '/user/movie-collection-preference') {
    if (req.method === 'PUT') qaPreferred = String(body.ranking_id);
    if (req.method === 'DELETE') {
      qaPreferred = null;
      res.statusCode = 204;
      res.end();
      return;
    }
    data = { ranking_id: qaPreferred };
  } else if (
    intersectionFixture &&
    /^\/movies\/collections\/[^/]+\/watchlists\/[^/]+\/intersection(?:\/remove)?$/.test(path)
  ) {
    const collection = path.split('/')[3];
    const list = lists.find((item) => item.id === path.split('/')[5]);
    if (!list || !qaCollections.some((item) => item.ranking_id === collection)) {
      res.statusCode = 404;
      data = { code: 'wishlist.not_found' };
    } else {
      const allowed = collection === QA_COLLECTION ? [100, 101] : [102];
      const matches = list.movies_wishlists
        .map((movie) => movie.tmdb_id)
        .filter((id) => allowed.includes(id))
        .sort((a, b) => a - b);
      if (req.method === 'POST') {
        const chosen = body.tmdb_ids as number[];
        if (
          !Array.isArray(chosen) ||
          !chosen.length ||
          chosen.some((id) => !matches.includes(id))
        ) {
          res.statusCode = 409;
          data = { code: 'wishlist.intersection_stale' };
        } else {
          list.movies_wishlists = list.movies_wishlists.filter(
            (movie) => !chosen.includes(movie.tmdb_id),
          );
          data = { removed_tmdb_ids: chosen, removed_count: chosen.length };
        }
      } else
        data = {
          items: matches
            .filter((id) => id > Number(url.searchParams.get('after') || '0'))
            .map((tmdb_id) => ({ tmdb_id })),
          next_cursor: null,
        };
    }
  } else if (
    intersectionFixture &&
    path === '/qa/watchlist-intersection/reset' &&
    req.method === 'POST'
  ) {
    lists[0]!.movies_wishlists = movies.slice(0, 4).map((m) => ({
      tmdb_id: m.tmdb_id,
      title: m.portuguese_title,
      title_english: m.english_title,
      url_image: m.url_image,
      release_date: m.release_date,
    }));
    res.statusCode = 204;
    res.end();
    return;
  } else if (path === '/rankings' || path === '/movies/collections')
    data = {
      items: qaCollections.map((item, i) => ({
        ranking_id: item.ranking_id,
        name: item.name,
        visibility: item.visibility,
        admission: item.admission,
        capabilities: item.capabilities,
        owned: true,
        archived: false,
        movie_count: qaCards.length,
        member_count: 3,
        cover_images: qaCards.slice(i, i + 4).map((film) => film.url_image),
        last_activity_at: now,
        created_at: now,
      })),
      next_cursor: null,
    };
  else if (
    path === '/ranking-invitations/incoming' ||
    path === '/movies/collections/invitations/incoming'
  )
    data = { items: [], next_cursor: null };
  else if (path.startsWith('/rankings/') || path.startsWith('/movies/collections/')) {
    const logical = path.replace(/^\/movies\/collections/, '/rankings');
    const parts = logical.split('/').filter(Boolean);
    const rank = [...qaCollections, ...qaFabCollections].find((x) => x.ranking_id === parts[1]);
    if (!rank) {
      res.statusCode = 404;
      data = { code: 'ranking.not_found' };
    } else if (parts.length === 2) data = rank;
    else if (parts[2] === 'statistics') {
      const months = Array.from({ length: 6 }, (_, i) => {
        const dt = new Date();
        dt.setUTCDate(1);
        dt.setUTCMonth(dt.getUTCMonth() - 5 + i);
        return { month: dt.toISOString().slice(0, 7), count: [3, 0, 7, 5, 8, 10][i] };
      });
      const repeat = rank.ranking_id === QA_REPEAT;
      const totals = qaCards.map((_, i) => fixtureAggregate(i, repeat));
      const ratingCount = totals.reduce((sum, row) => sum + row.votes, 0);
      const ratingTotal = totals.reduce((sum, row) => sum + row.total, 0);
      const runtime = qaCards.reduce((sum, row) => sum + row.runtime, 0);
      data = {
        total_movies: qaCards.length,
        total_runtime: runtime,
        average_runtime: runtime / qaCards.length,
        average_rating: ratingTotal / ratingCount,
        rating_count: ratingCount,
        movies_by_genre: genres.map((g, i) => ({
          genre_id: g.id,
          name: g.name,
          tmdb_id: g.tmdb_id,
          count: Math.max(1, 20 - i),
        })),
        movies_by_month: months,
        personal: {
          rating_count: 12,
          average_rating: 8.2,
          average_runtime: 119,
          movies_added: 4,
          total_runtime: 1428,
          rated_movies: 12,
        },
      };
    } else if (parts[2] === 'rounds' && parts[4] === 'rating' && parts[5] === 'me') {
      const round = parts[3]!;
      if (req.method === 'PATCH' || req.method === 'POST') {
        scores.set(round, Number(body.score));
        if (Object.hasOwn(body, 'comment'))
          ratingComments.set(round, typeof body.comment === 'string' ? body.comment : null);
        res.statusCode = req.method === 'POST' ? 201 : 200;
        data = {
          round_id: round,
          score: Number(body.score),
          ...(ratingComments.has(round) ? { comment: ratingComments.get(round) } : {}),
        };
      } else
        data = {
          round_id: round,
          score: scores.get(round) ?? 8,
          ...(ratingComments.has(round) ? { comment: ratingComments.get(round) } : {}),
        };
    } else if (
      collectionAddFixture &&
      parts[2] === 'entries' &&
      parts[3] === 'catalog' &&
      parts.length === 4 &&
      req.method === 'POST'
    ) {
      collectionAddWrites++;
      if (collectionDialogFixture) await new Promise((resolve) => setTimeout(resolve, 650));
      if (collectionDialogFixture && body.movie_id === qaId(99004)) {
        res.statusCode = 502;
        data = { code: 'ranking.catalog_unavailable' };
      } else if (body.movie_id === collectionAddCard.movie_id) {
        res.statusCode = collectionAddConfirmed ? 200 : 201;
        collectionAddConfirmed = true;
        entryDescriptions.set(
          rank.ranking_id + ':' + collectionAddCard.entry_id,
          typeof body.entry_description === 'string' ? body.entry_description : null,
        );
        data = { entry_id: collectionAddCard.entry_id };
      } else {
        res.statusCode = 400;
        data = { code: 'ranking.invalid_catalog_entry' };
      }
    } else if (parts[2] === 'entries' && parts[3] === 'catalog' && parts[4] === 'search') {
      const results = qaCards
        .filter((f) =>
          f.portuguese_title.toLowerCase().includes(String(body.query || '').toLowerCase()),
        )
        .slice(0, 20);
      data = {
        items:
          collectionAddFixture && String(body.query).includes('QA ')
            ? [
                {
                  movie_id: String(body.query).includes('Rejected')
                    ? qaId(99003)
                    : String(body.query).includes('Uncertain')
                      ? qaId(99004)
                      : collectionAddCard.movie_id,
                  title: String(body.query).includes('Rejected')
                    ? 'QA Rejected Film'
                    : String(body.query).includes('Uncertain')
                      ? 'QA Uncertain Film'
                      : collectionAddCard.portuguese_title,
                  release_date: collectionAddCard.release_date,
                  poster_path: collectionAddCard.url_image,
                  already_added:
                    !/Rejected|Uncertain/.test(String(body.query)) && collectionAddConfirmed,
                  entry_id:
                    !/Rejected|Uncertain/.test(String(body.query)) && collectionAddConfirmed
                      ? collectionAddCard.entry_id
                      : null,
                  tmdb_id: String(body.query).includes('Rejected')
                    ? 99003
                    : String(body.query).includes('Uncertain')
                      ? 99004
                      : collectionAddCard.tmdb_id,
                },
              ]
            : results.map((f) => ({
                movie_id: f.movie_id,
                title: f.portuguese_title,
                release_date: f.release_date,
                poster_path: f.url_image,
                already_added: true,
                entry_id: f.entry_id,
                tmdb_id: f.tmdb_id,
              })),
        page: Number(body.page || 1),
        has_more: false,
      };
    } else if (parts[2] === 'entries' && parts[3] === 'tmdb' && parts[4] === 'search') {
      data = {
        items: [
          {
            tmdb_id: 100,
            title: 'Sol',
            original_title: null,
            release_date: '2025-06-15',
            poster_path: '/film0.png',
          },
          {
            tmdb_id: 99001,
            title: 'Sol — uma nova aventura',
            original_title: null,
            release_date: '2025-08-01',
            poster_path: '/film1.png',
          },
        ],
        page: Number(body.page || 1),
        has_more: false,
      };
    } else if (parts[2] === 'entries' && parts[3] === 'tmdb' && req.method === 'POST') {
      const providerEntry = collectionDialogFixture
        ? collectionDialogProviderCard.entry_id
        : qaId(99001);
      res.statusCode = collectionDialogFixture && collectionDialogProviderConfirmed ? 200 : 201;
      if (collectionDialogFixture) collectionDialogProviderConfirmed = true;
      entryDescriptions.set(
        rank.ranking_id + ':' + providerEntry,
        typeof body.entry_description === 'string' ? body.entry_description : null,
      );
      data = { entry_id: providerEntry };
    } else if (parts[2] === 'members')
      data = {
        items: revealFixtures
          ? [
              {
                membership_id: qaId(980),
                display_name: 'Marina',
                ...badgeFixture(50, true),
                ...scopedAvatar,
                capabilities: ['READ', 'ADD_ENTRY', 'REVEAL_OWN_ENTRY'],
              },
            ]
          : [],
        next_cursor: null,
      };
    else if (parts[2] === 'invitations') data = { items: [], next_cursor: null };
    else if (parts[2] === 'library' && parts.length === 3) {
      const title = url.searchParams.get('title') || '',
        sort = url.searchParams.get('sort') || 'TITLE_ASC',
        page = Number(url.searchParams.get('page') || 1),
        size = Number(url.searchParams.get('size') || 30);
      let source = qaCards;
      if (collectionAddFixture && collectionAddConfirmed && rank.ranking_id === QA_COLLECTION) {
        if (sort === 'ADDED_DESC' && size === 10 && collectionAddStaleReads === 0)
          collectionAddStaleReads++;
        else source = [collectionAddCard, ...qaCards];
      }
      if (
        collectionDialogFixture &&
        collectionDialogProviderConfirmed &&
        rank.ranking_id === QA_COLLECTION
      )
        source = [collectionDialogProviderCard, ...source];
      let items = source.filter((x) =>
        x.portuguese_title.toLowerCase().includes(title.toLowerCase()),
      );
      if (sort === 'ADDED_ASC') items = [...items].reverse();
      else if (sort === 'TITLE_ASC')
        items = [...items].sort((a, b) => a.portuguese_title.localeCompare(b.portuguese_title));
      items = items.map((x) => {
        const repeat = rank.ranking_id === QA_REPEAT;
        const aggregate = fixtureAggregate(
          qaCards.findIndex((film) => film.entry_id === x.entry_id),
          repeat,
        );
        return {
          ...x,
          rating_total: String(aggregate.total),
          rating_votes: String(aggregate.votes),
          round_count: repeat ? 2 : 1,
        };
      });
      data = { items: items.slice((page - 1) * size, page * size), total: items.length, genres };
    } else if (parts[2] === 'library') {
      const i = qaCards.findIndex((x) => x.entry_id === parts[3]),
        m = movies[i],
        film = qaCards[i];
      if (i < 0 || !m || !film) {
        res.statusCode = 404;
        data = { code: 'ranking.not_found' };
      } else if (parts[4] === 'rounds') {
        const rounds = rank.ranking_id === QA_REPEAT ? [qaRound(i, 2), qaRound(i)] : [qaRound(i)];
        data = {
          items: rounds.filter((r) => r.number < Number(url.searchParams.get('before') || 999)),
          next_cursor: null,
        };
      } else
        data = {
          film: {
            ...film,
            rating_total: String(fixtureAggregate(i, rank.ranking_id === QA_REPEAT).total),
            rating_votes: String(fixtureAggregate(i, rank.ranking_id === QA_REPEAT).votes),
            round_count: rank.ranking_id === QA_REPEAT ? 2 : 1,
            partial: hiddenFixture(i, 1),
          },
          description: m.description,
          entry_description: entryDescriptions.has(rank.ranking_id + ':' + parts[3])
            ? entryDescriptions.get(rank.ranking_id + ':' + parts[3])
            : 'Cinema com amigos, sessão de sábado.',
          can_edit_entry_description: rank.can_manage_settings,
          director: m.director,
          imdb_id: m.imdb_id,
          portuguese_url_trailer: null,
          english_url_trailer: null,
          genres: m.genres,
          repeat_rounds_enabled: rank.ranking_id === QA_REPEAT,
          latest_round: qaRound(i, rank.ranking_id === QA_REPEAT ? 2 : 1),
          added_by_display_name: 'Alex',
          ...(process.env.QA_SCOPED_AVATARS === 'true' ? { added_by_avatar_url: peerAvatar } : {}),
          ...(identityBadges
            ? { added_by_progression_badge: { highest_level_badge: 90, legacy_badge: true } }
            : {}),
          added_by_public_code: qaId(901),
          added_by_deleted: false,
        };
    } else if (parts[2] === 'entries' && parts[4] === 'description' && req.method === 'PUT') {
      const note = typeof body.entry_description === 'string' ? body.entry_description : null;
      entryDescriptions.set(rank.ranking_id + ':' + parts[3], note);
      data = { entry_description: note };
    } else if (parts[2] === 'entries' && parts[4] === 'ratings' && parts[5] === 'aggregate')
      data = {
        entry_id: parts[3],
        ...fixtureAggregate(
          qaCards.findIndex((x) => x.entry_id === parts[3]),
          rank.ranking_id === QA_REPEAT,
        ),
        partial: hiddenFixture(
          qaCards.findIndex((x) => x.entry_id === parts[3]),
          1,
        ),
      };
    else if (parts[2] === 'entries' && parts[4] === 'rounds') {
      const i = qaCards.findIndex((x) => x.entry_id === parts[3]),
        r = parts[5],
        round = qaRound(i, r === qaRound(i, 2).round_id ? 2 : 1);
      if (parts[6] === 'reveal' && req.method === 'POST') {
        revealedRounds.add(round.round_id);
        data = { round_id: round.round_id, round_number: round.number, revealed: true };
      } else if (parts[6] === 'reviews' && parts[7] === 'me')
        data = {
          round_id: r,
          present: true,
          score: ownScore(i, r!),
          recoverable_until: null,
          ...(ratingComments.has(r!) ? { comment: ratingComments.get(r!) } : {}),
        };
      else if (parts[6] === 'reviews' && !round.revealed)
        data = { round_id: r, revealed: false, total: 0, items: [] };
      else if (parts[6] === 'reviews')
        data = {
          round_id: r,
          revealed: true,
          total: 3,
          items: [
            {
              public_code: qaId(900),
              display_name: 'Marina',
              ...badgeFixture(50, true),
              ...scopedAvatar,
              deleted: false,
              own: false,
              score: 10,
              created_at: now,
              updated_at: null,
            },
            {
              public_code: qaId(901),
              display_name: 'Alex',
              ...badgeFixture(90, true),
              deleted: false,
              own: true,
              score: ownScore(i, r!),
              ...(ratingComments.has(r!) ? { comment: ratingComments.get(r!) } : {}),
              created_at: now,
              updated_at: null,
            },
            {
              public_code: qaId(902),
              display_name: 'Rafa',
              ...badgeFixture(null, false),
              deleted: false,
              own: false,
              score: 9,
              created_at: now,
              updated_at: null,
            },
          ],
        };
      else if (parts[6] === 'ratings')
        data = round.revealed
          ? { round_id: r, revealed: true, total: 19 + ownScore(i, r!), votes: 3 }
          : { round_id: r, revealed: false, total: null, votes: null };
      else if (r) data = { round_id: r, round_number: round.number, revealed: round.revealed };
      else data = { items: [round], next_cursor: null };
    } else if (parts[2] === 'settings' && parts[3] === 'name') {
      if (req.method === 'PUT') rank.name = String(body.name);
      data = { name: rank.name };
    } else if (parts[2] === 'settings' && parts[3] === 'visibility')
      data = { visibility: rank.visibility };
    else if (parts[2] === 'settings' && parts[3] === 'rounds')
      data = { repeat_enabled: rank.ranking_id === QA_REPEAT };
    else if (parts[2] === 'integrations' && parts[4] === 'diagnostics')
      data = {
        configured: true,
        dispatch_enabled: true,
        pending_count: 0,
        reserved_count: 0,
        exhausted_count: 0,
      };
    else if (parts[2] === 'integrations') data = [{ provider: 'DISCORD', configured: true }];
    else {
      res.statusCode = 404;
      data = { code: 'ranking.not_found' };
    }
  } else if (path === '/public/registration-mode' || path === '/restricted/registration-mode') {
    data = { mode: 'INVITE_ONLY' };
  } else if (path === '/restricted/registration-waitlist') {
    data = {
      items: [
        {
          request_id: qaId(8001),
          email: 'candidate-one@example.invalid',
          requested_at: now,
          status: 'PENDING',
        },
        {
          request_id: qaId(8002),
          email: 'candidate-two@example.invalid',
          requested_at: now,
          status: 'DELIVERY_FAILED',
        },
      ],
      next_cursor: null,
    };
  } else if (path === '/qa/token')
    data = { token: token(), warning: 'Local QA fixture only; not valid for any real backend' };
  else if (path === '/movie/genres' || path === '/movie/genres-with-movies') data = genres;
  else if (path === '/statistic/movies')
    data =
      dashboardScenario === 'empty'
        ? {
            total_number_of_movies: 0,
            average_rate: 0,
            average_runtime: 0,
            movies_by_gender: {},
            movies_six_months_ago: {},
          }
        : dashboardScenario
          ? {
              total_number_of_movies: 336,
              average_rate: 6.8,
              average_runtime: 117,
              movies_by_gender: Object.fromEntries(
                genres
                  .slice(0, 18)
                  .map((genre, index) => [genre.name, Math.max(1, 142 - index * 9)]),
              ),
              movies_six_months_ago: {
                Maio: 4,
                Junho: 3,
                Julho: 3,
                Agosto: 2,
                Setembro: 1,
                Outubro: 1,
                Novembro: 0,
              },
            }
          : {
              total_number_of_movies: 42,
              average_rate: 8.2,
              average_runtime: 123,
              movies_by_gender: { Drama: 16, 'Ficção científica': 12, Aventura: 8, Comédia: 6 },
              movies_six_months_ago: {
                Maio: 4,
                Junho: 8,
                Julho: 6,
                Agosto: 10,
                Setembro: 7,
                Outubro: 7,
              },
            };
  else if (path.includes('/credits')) {
    if (creditsDelay) await new Promise((resolve) => setTimeout(resolve, creditsDelay));
    data = {
      cast: Array.from({ length: 18 }, (_, index) => ({
        id: index + 1,
        name: `Pessoa fictícia ${index + 1}`,
        original_name: `Pessoa fictícia ${index + 1}`,
        known_for_department: 'Acting',
        character: index ? 'Participação de demonstração' : 'Protagonista',
        profile_path: index % 3 === 0 ? null : `/person${index}.png`,
      })),
      crew: Array.from({ length: 8 }, (_, index) => ({
        id: index + 101,
        name: `Equipe fictícia ${index + 1}`,
        original_name: `Equipe fictícia ${index + 1}`,
        known_for_department: 'Directing',
        department: 'Directing',
        job: 'Director',
        profile_path: index % 2 ? `/person${index + 20}.png` : null,
      })),
    };
  } else if (path.includes('/watch-providers')) {
    if (providerDelay) await new Promise((resolve) => setTimeout(resolve, providerDelay));
    const provider = (id: number, name: string) => ({
      provider_id: id,
      provider_name: name,
      logo_path: `/film${id % 8}.png`,
      display_priority: id,
    });
    data = {
      id: 100,
      results: {
        BR: {
          link: 'https://www.themoviedb.org/',
          flatrate: [provider(1, 'Assinatura fictícia'), provider(2, 'Cinema de demonstração')],
          rent: [provider(3, 'Locadora fictícia')],
          buy: [provider(4, 'Compra de demonstração')],
          free: [provider(5, 'Catálogo gratuito fictício')],
          ads: [provider(6, 'Canal fictício com anúncios')],
        },
      },
    };
  } else if (path.endsWith('/summary')) {
    if (summaryDelay) await new Promise((resolve) => setTimeout(resolve, summaryDelay));
    const m = movies.find((m) => path.includes(String(m.tmdb_id))) || movies[0]!;
    data = {
      ...m,
      backdrop_path: '/backdrop.png',
      url_image_portuguese: quickAddFixture ? `/film${m.tmdb_id - 100}.png` : m.url_image,
      url_image_english: quickAddFixture ? `/film${m.tmdb_id - 100}.png` : m.url_image,
      genres: m.genres.map((g) => g!.name),
    };
  } else if (path.endsWith('/info')) {
    const m = movies[0]!;
    data = { title: m.portuguese_title, description: m.description, url_image: '' };
  } else if (path.startsWith('/movie/tmdb'))
    data = {
      page: Number(url.searchParams.get('page') || 1),
      total_pages: 1,
      total_results: movies.length,
      results: movies.map((m) => ({
        id: m.tmdb_id,
        title: m.portuguese_title,
        original_title: m.original_title,
        poster_path: `/film${m.tmdb_id - 100}.png`,
        backdrop_path: '',
        overview: m.description,
        release_date: m.release_date,
        vote_average: 8.4,
        vote_count: 152,
        genre_ids: [878],
      })),
    };
  else if (path === '/restricted/movies/catalog/manual' && req.method === 'GET') {
    res.statusCode = 204;
    res.end();
    return;
  } else if (path === '/restricted/user/invite') {
    if (req.method === 'POST') {
      const invite = { code: `DEMO-${invites.length + 1}` };
      invites.push(invite);
      data = invite;
    } else data = invites;
  } else if (path.startsWith('/restricted/user/invite/')) {
    invites = invites.filter((i) => !path.includes(i.code));
    data = {};
  } else if (path === '/restricted/user')
    data = [
      { ...user, ...badgeFixture(90, qaLegacy.get(qaProgressAccount) === true) },
      {
        ...user,
        ...badgeFixture(20, qaLegacy.get(qaProgressOther) === true),
        ...scopedAvatar,
        id: qaProgressOther,
        name: 'Outro cinéfilo',
        email: 'other@moviemux.test',
        roles: ['USER'],
      },
    ];
  else if (path.startsWith('/restricted/user/')) {
    const email = decodeURIComponent(path.split('/')[3] || user.email);
    data =
      email === 'other@moviemux.test'
        ? {
            ...user,
            ...badgeFixture(20, qaLegacy.get(qaProgressOther) === true),
            ...scopedAvatar,
            id: qaProgressOther,
            name: 'Outro cinéfilo',
            email,
            roles: ['USER'],
          }
        : {
            ...user,
            ...badgeFixture(90, qaLegacy.get(qaProgressAccount) === true),
            ...scopedAvatar,
            email,
          };
  } else if (path === '/user' || path.startsWith('/user/update')) {
    if (req.method === 'GET' && profileDelay)
      await new Promise((resolve) => setTimeout(resolve, profileDelay));
    if (req.method === 'PATCH') Object.assign(user, body);
    if (req.method === 'GET' && dashboardScenario === 'personal-error') {
      res.statusCode = 503;
      data = { message: 'Disposable personal statistics fixture unavailable' };
    } else
      data = dashboardScenario
        ? {
            ...user,
            statistics: {
              ...user.statistics,
              ratings_given:
                dashboardScenario === 'no-personal-ratings'
                  ? 0
                  : dashboardScenario === 'missing-personal'
                    ? null
                    : 24,
              registered_movies: dashboardScenario === 'missing-personal' ? null : 7,
              display_time:
                dashboardScenario === 'missing-personal'
                  ? null
                  : dashboardScenario === 'no-personal-ratings'
                    ? 0
                    : 3000,
              average_rating_movies:
                dashboardScenario === 'missing-personal'
                  ? null
                  : dashboardScenario === 'no-personal-ratings'
                    ? 0
                    : 7.5,
            },
          }
        : user;
  } else if (
    process.env.QA_MINI_PROFILE_FOLLOWER === 'true' &&
    path === '/user/wishlist/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/followers'
  ) {
    data = {
      items: [
        { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Caio Fixture', avatar_url: null },
      ],
      next_cursor: null,
    };
  } else if (
    process.env.QA_MINI_PROFILE_FOLLOWER === 'true' &&
    path ===
      '/mini-profiles/watchlist-follower/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb' &&
    req.headers['x-moviemux-profile-follower-count'] === 'true'
  ) {
    data = {
      display_name: 'Caio Fixture',
      avatar_url: null,
      member_since: '2025-01',
      level: 4,
      progress: 40,
      progression_badge: { highest_level_badge: null, legacy_badge: false },
      public_watchlists: [
        { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Lista pública de teste' },
      ],
      watchlist_follower_count: 2,
    };
  } else if (path === '/user/wishlist') {
    if (req.method === 'POST') {
      const list = {
        ...lists[0]!,
        id: `list-${lists.length + 1}`,
        name: String(body.name || 'Nova lista'),
        movies_wishlists: [],
      };
      lists.push(list);
      data = list;
    } else data = lists;
  } else if (path.startsWith('/user/wishlist/')) {
    const id = path.split('/')[3];
    const index = lists.findIndex((l) => l.id === id);
    const list = lists[index];
    if (path.endsWith('/movies-rated')) data = { movie_tmdb_ids: [100] };
    else if (req.method === 'DELETE') {
      if (index >= 0) lists.splice(index, 1);
      data = {};
    } else if (req.method === 'PUT') {
      if (list) Object.assign(list, body);
      data = list;
    } else if (req.method === 'PATCH') {
      if (watchlistFeedbackFixture) {
        watchlistFeedbackWrites++;
        await new Promise((resolve) => setTimeout(resolve, 250));
        if (Number(body.tmdbId) === 105) {
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Synthetic rejected write' }));
          return;
        }
      }
      const m = movies.find((m) => m.tmdb_id === Number(body.tmdbId));
      if (list && m && !list.movies_wishlists.some((x) => x.tmdb_id === m.tmdb_id))
        list.movies_wishlists.push({
          tmdb_id: m.tmdb_id,
          title: m.portuguese_title,
          title_english: m.english_title,
          url_image: m.url_image,
          release_date: m.release_date,
        });
      data = list;
    } else data = list;
  } else if (path.startsWith('/movie/note')) {
    const id = String(body.movie_id || path.split('/')[3]);
    const m = movies.find((m) => m.id === id) || movies[0]!;
    if (req.method === 'DELETE') m.notes = [];
    else if (req.method !== 'GET')
      m.notes = [
        {
          note: Number(body.note),
          createdAt: now,
          updatedAt: now,
          user: { id: user.id, name: user.name },
        },
      ];
    data = m.notes;
  } else if (path === '/movie') {
    if (req.method === 'POST') {
      const m = { ...movies[0]!, ...body, id: `movie-${movies.length + 1}` };
      movies.push(m as (typeof movies)[number]);
      data = m;
    } else {
      const query = (url.searchParams.get('title') || '').toLowerCase();
      if (query && searchDelay) await new Promise((resolve) => setTimeout(resolve, searchDelay));
      const found = movies.filter((m) => m.portuguese_title.toLowerCase().includes(query));
      const pageNumber = Math.max(1, Number(url.searchParams.get('page')) || 1);
      const pageSize = Math.max(1, Math.min(120, Number(url.searchParams.get('size')) || 30));
      data = {
        content: found.slice((pageNumber - 1) * pageSize, pageNumber * pageSize),
        total_elements: found.length,
        total_pages: Math.ceil(found.length / pageSize),
        number: pageNumber - 1,
        size: pageSize,
        last: pageNumber * pageSize >= found.length,
        first: pageNumber === 1,
        empty: !found.length,
      };
    }
  } else if (path.startsWith('/movie/')) {
    const id = path.split('/')[2];
    const m = movies.find((m) => m.id === id);
    if (req.method === 'PUT' && m) Object.assign(m, body);
    data = m || movies[0];
  } else if (req.method === 'GET') {
    res.statusCode = 404;
    data = { message: `Unimplemented QA fixture: ${path}` };
  }
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(data));
});
server.listen(port, '127.0.0.1', () =>
  console.log(`MovieMux QA API (fictional data only): ${origin}`),
);
