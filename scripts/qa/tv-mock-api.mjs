// Synthetic loopback fixture only; no external I/O and no production credentials.
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
const C = '11111111-1111-4111-8111-111111111111',
  E = '22222222-2222-4222-8222-222222222222',
  S = '33333333-3333-4333-8333-333333333333',
  P = '44444444-4444-4444-8444-444444444444',
  M = '55555555-5555-4555-8555-555555555555';
const base = '/tv/collections',
  scoped = base + '/' + C,
  entry = scoped + '/entries/' + E,
  episode = entry + '/episodes/' + P,
  season = entry + '/seasons/' + S;
const grants = [
  'READ',
  'RATE_OWN',
  'ADD_ENTRY',
  'INVITE_MEMBER',
  'REVEAL_OWN_ENTRY',
  'REVEAL_ENTRY',
];
const identityBadge = { highest_level_badge: 50, legacy_badge: true };
const peerBadge = { highest_level_badge: 20, legacy_badge: false };
const qaAvatar = process.env.QA_TV_AVATAR_JPEG
  ? '/avatars/75000000-0000-4000-8000-000000000001'
  : null;
const avatarProjection = qaAvatar ? { avatar_url: qaAvatar } : {};
let mode = 'INVITATION',
  score = null,
  revealed = false;
const independent = {
  series: { score: null, revealed: false, peerScore: 6 },
  season: { score: null, revealed: false, peerScore: 4 },
};
const summary = () => ({
  collection_id: C,
  name: 'Séries da madrugada',
  visibility: 'PRIVATE',
  admission: mode,
  owned: true,
  capabilities: grants,
  member_count: 2,
});
const series = {
  tmdb_id: 123,
  name: 'Entre constelações',
  original_name: 'Between constellations',
  poster_path: null,
  backdrop_path: null,
  first_air_date: '2026-01-10',
};
const item = { ...series, entry_id: E, series_id: '66666666-6666-4666-8666-666666666666' };
const episodeItem = () => ({
  episode_id: P,
  episode_number: 1,
  air_date: '2026-01-10',
  runtime: 45,
  revealed,
  own_score: score,
});
const token =
  'e30.' +
  Buffer.from(
    JSON.stringify({
      id: 'qa-tv-user',
      name: 'QA TV',
      sub: 'qa@test.local',
      roles: ['USER'],
      exp: Math.floor(Date.now() / 1000) + 86400,
    }),
  ).toString('base64url') +
  '.SYNTHETIC';
createServer(async (req, res) => {
  const path = new URL(req.url, 'http://127.0.0.1').pathname,
    method = req.method;
  let raw = '';
  for await (const chunk of req) raw += chunk;
  res.setHeader('content-type', 'application/json');
  res.setHeader('cache-control', 'no-store');
  const json = (value, status = 200) => {
    res.statusCode = status;
    res.end(JSON.stringify(value));
  };
  const empty = (status) => {
    res.statusCode = status;
    res.end();
  };
  if (path === '/login' && method === 'POST') {
    mode = 'INVITATION';
    score = null;
    revealed = false;
    for (const state of Object.values(independent)) {
      state.score = null;
      state.revealed = false;
    }
    return json({ access_token: token });
  }
  if (!req.headers.authorization?.startsWith('Bearer ')) return json({}, 401);
  if (path === '/recommendations/unread-count' && method === 'GET') return json({ count: 0 });
  const recPeer = {
    recipient_id: '73000000-0000-4000-8000-000000000002',
    display_name: 'Colega de QA',
    avatar_url: null,
    progression_badge: { highest_level_badge: 10, legacy_badge: false },
  };
  if (path === '/recommendations/recipients' && method === 'GET')
    return json({ items: [recPeer], next_cursor: null });
  if (path === '/recommendations' && method === 'POST') {
    const draft = JSON.parse(raw);
    if (
      draft.recipient_id !== recPeer.recipient_id ||
      draft.media_type !== 'TV' ||
      draft.tmdb_id !== series.tmdb_id
    )
      return json({}, 400);
    const counterpart = {
      display_name: recPeer.display_name,
      avatar_url: null,
      progression_badge: recPeer.progression_badge,
    };
    return json(
      {
        recommendation_id: '73000000-0000-4000-8000-000000000003',
        direction: 'OUTGOING',
        counterpart,
        media_type: 'TV',
        tmdb_id: draft.tmdb_id,
        title: draft.title,
        poster_path: draft.poster_path,
        message: draft.message,
        created_at: new Date().toISOString(),
        unread: false,
        response: null,
        responded_at: null,
      },
      201,
    );
  }
  if (qaAvatar && path === qaAvatar && method === 'GET') {
    if (!req.headers.authorization?.startsWith('Bearer ')) return json({}, 401);
    res.setHeader('content-type', 'image/jpeg');
    return res.end(readFileSync(process.env.QA_TV_AVATAR_JPEG));
  }
  if (path === '/user/avatar' && method === 'GET') return json({ enabled: true, avatar_url: null });
  if (path === '/user') return json({ id: 'qa-tv-user', name: 'QA TV', roles: ['USER'] });
  if (path === base && method === 'GET') return json({ items: [summary()], next_cursor: null });
  if (path === base && method === 'POST') return json(summary(), 201);
  if (path === base + '/invitations/incoming') return json([]);
  if (path === scoped && method === 'GET') return json(summary());
  if (path === scoped + '/settings/admission' && method === 'PUT') {
    mode = JSON.parse(raw).admission;
    return json(summary());
  }
  if (path === scoped + '/invitations/email' && method === 'POST') return empty(202);
  if (path === '/progression/me' && method === 'GET')
    return json({
      policy_version: 'xp-v1',
      level: 53,
      total_xp: '5300.0',
      xp_into_level: '0.0',
      xp_to_next_level: '100.0',
      ...identityBadge,
    });
  if (path === scoped + '/members' && method === 'GET')
    return json([
      {
        membership_id: M,
        display_name: 'QA TV',
        owned: true,
        capabilities: grants,
        progression_badge: identityBadge,
        ...avatarProjection,
      },
    ]);
  if (path === scoped + '/entries' && method === 'GET')
    return json({ items: [item], next_cursor: null });
  if (path === scoped + '/entries/tmdb' && method === 'POST') return json(item);
  if (path === '/tv/catalog/search' && method === 'GET')
    return json({ page: 1, total_pages: 1, items: [series] });
  if (path === entry + '/seasons' && method === 'GET')
    return json([{ season_id: S, tmdb_id: 234, season_number: 1, episode_count: 1, synced: true }]);
  if (path === entry + '/seasons/' + S + '/sync' && method === 'POST') return empty(204);
  if (path === entry + '/seasons/' + S + '/episodes' && method === 'GET')
    return json([episodeItem()]);
  for (const [kind, scopePath, detailPath, identity] of [
    ['series', entry, entry + '/rating', { entry_id: E }],
    ['season', season, season, { season_id: S }],
  ]) {
    const state = independent[kind];
    if (path === detailPath && method === 'GET')
      return json({
        ...identity,
        ...(kind === 'season' ? { season_number: 1 } : {}),
        own_score: state.score,
        revealed: state.revealed,
        can_reveal: !state.revealed,
        review_count: state.revealed ? (state.score === null ? 1 : 2) : null,
        total_score: state.revealed ? (state.score ?? 0) + state.peerScore : null,
        average_rating: state.revealed
          ? ((state.score ?? 0) + state.peerScore) / (state.score === null ? 1 : 2)
          : null,
      });
    if (path === scopePath + '/reviews' && method === 'GET') {
      // Fail the fixture if the browser asks for peer rows in a hidden scope.
      if (!state.revealed) return json({}, 409);
      return json({
        revealed: true,
        reviews: [
          ...(state.score === null
            ? []
            : [{ display_name: 'QA TV', score: state.score, progression_badge: identityBadge }]),
          {
            display_name: 'Colega de QA',
            score: state.peerScore,
            progression_badge: peerBadge,
            ...avatarProjection,
          },
        ],
      });
    }
    if (path === scopePath + '/rating/me' && method === 'PUT') {
      const rating = JSON.parse(raw);
      if (
        Object.keys(rating).length !== 1 ||
        !Number.isInteger(rating.score) ||
        rating.score < 0 ||
        rating.score > 10
      )
        return json({}, 400);
      state.score = rating.score;
      return json({ ...identity, score: state.score });
    }
    if (path === scopePath + '/reveal' && method === 'POST') {
      if (raw) return json({}, 400);
      state.revealed = true;
      return json({ ...identity, revealed: true });
    }
  }
  if (path === episode && method === 'GET')
    return json({
      ...episodeItem(),
      can_reveal: !revealed,
      review_count: revealed ? 2 : null,
      total_score: revealed ? (score ?? 0) + 8 : null,
      average_rating: revealed ? ((score ?? 0) + 8) / 2 : null,
    });
  if (path === episode + '/reviews' && method === 'GET')
    return json({
      revealed,
      reviews: revealed
        ? [
            { display_name: 'QA TV', score: score ?? 0, progression_badge: identityBadge },
            {
              display_name: 'Colega de QA',
              score: 8,
              progression_badge: peerBadge,
              ...avatarProjection,
            },
          ]
        : [],
    });
  if (path === episode + '/rating/me' && method === 'PUT') {
    score = JSON.parse(raw).score;
    return json({ episode_id: P, score });
  }
  if (path === episode + '/reveal' && method === 'POST') {
    if (raw) return json({}, 400);
    revealed = true;
    return json({ episode_id: P, revealed: true });
  }
  return json({}, 404);
}).listen(Number(process.env.QA_API_PORT || 3141), '127.0.0.1');
