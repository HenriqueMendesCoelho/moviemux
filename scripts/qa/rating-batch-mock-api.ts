/** Fictional loopback-only batch-copy visual fixture. Never deploy. */
import { createServer } from 'node:http';
const port = Number(process.env.QA_API_PORT || 3191);
const dest = '11111111-1111-4111-8111-111111111111',
  source = '22222222-2222-4222-8222-222222222222';
const now = new Date().toISOString(),
  id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const user = {
  id: 'qa-user',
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
const token =
  Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url') +
  '.' +
  Buffer.from(
    JSON.stringify({
      sub: user.email,
      id: user.id,
      name: user.name,
      aud: ['https://www.moviemux.com/api'],
      roles: user.roles,
      exp: Math.floor(Date.now() / 1000) + 86400,
    }),
  ).toString('base64url') +
  '.qa-fixture-not-a-real-signature';
const rank = (ranking_id: string) => ({
  ranking_id,
  name: ranking_id === dest ? 'Cinema pessoal' : 'Cineminha oficial',
  visibility: 'PRIVATE',
  admission: 'INVITATION',
  capabilities: ranking_id === dest ? ['READ', 'RATE_OWN'] : ['READ'],
  archived: false,
  owned: ranking_id === dest,
});
const titles = ['Além do horizonte', 'A última órbita', 'Dias de verão'];
const entry = (ranking: string, i: number) => ({
  entry_id: id((ranking === dest ? 100 : 200) + i),
  movie_id: id(300 + i),
  tmdb_id: 100 + i,
  original_title: titles[i],
  english_title: titles[i],
  portuguese_title: titles[i],
  url_image: null,
  release_date: '2025-06-15',
  runtime: 115,
  created_at: now,
});
const round = (ranking: string, i: number) => ({
  round_id: id((ranking === dest ? 400 : 500) + i),
  number: ranking === dest ? 2 : 1,
  description: null,
  created_at: now,
  updated_at: null,
  revealed: true,
});
const prepared = new Map<string, { round_id: string; score: number }>();
const copied = new Map<string, number>();
let applyCount = 0;
createServer(async (req, res) => {
  const path = new URL(req.url || '/', 'http://127.0.0.1').pathname
    .replace(/^\/api\//, '/')
    .replace(/^\/movies\/collections/, '/rankings');
  let raw = '';
  for await (const chunk of req) raw += chunk;
  let body: { items: { destination_round_id: string; preview_token: string }[] } = { items: [] };
  if (raw)
    try {
      body = JSON.parse(raw);
    } catch {
      /* local fixture */
    }
  let data: unknown;
  let status = 200;
  if (path === '/qa/reset') {
    prepared.clear();
    copied.clear();
    applyCount = 0;
    data = { ok: true };
  } else if (path === '/qa/count') data = { apply_count: applyCount };
  else if (path === '/login')
    data = { access_token: token, expires: new Date(Date.now() + 86400000).toISOString() };
  else if (path === '/recommendations/unread-count') data = { count: 0 };
  else if (path === '/user') data = user;
  else if (path === '/user/movie-collection-preference') data = { ranking_id: dest };
  else if (path === '/ranking-invitations/incoming') data = { items: [], next_cursor: null };
  else if (path === '/rankings') data = { items: [rank(dest), rank(source)], next_cursor: null };
  else if (path.startsWith('/rankings/')) {
    const parts = path.split('/').filter(Boolean),
      ranking = parts[1]!;
    if (ranking !== dest && ranking !== source) {
      status = 404;
      data = { code: 'ranking.not_found' };
    } else if (parts.length === 2) data = rank(ranking);
    else if (parts[2] === 'entries' && parts.length === 3)
      data = { items: titles.map((_, i) => entry(ranking, i)), next_cursor: null };
    else if (parts[2] === 'entries' && parts[4] === 'rounds' && parts.length === 5) {
      const i = titles.findIndex((_, i) => entry(ranking, i).entry_id === parts[3]);
      data = { items: [round(ranking, i)], next_cursor: null };
    } else if (parts[2] === 'ratings' && parts[4] === 'copy-bulk-preview') {
      data = {
        items: body.items.map((item, index: number) => ({
          index,
          status:
            item.destination_round_id === round(dest, 1).round_id ? 'DESTINATION_EXISTS' : 'READY',
          source_score: item.destination_round_id === round(dest, 1).round_id ? null : 8,
        })),
      };
    } else if (parts[2] === 'entries' && parts[8] === 'copy-preview') {
      const r = parts[5]!,
        key = 'A'.repeat(263) + (prepared.size % 10);
      prepared.set(key, { round_id: r, score: 8 });
      data = {
        status: 'READY',
        source_score: 8,
        preview_token: key,
        expires_at: new Date(Date.now() + 120000).toISOString(),
      };
    } else if (parts[2] === 'ratings' && parts[4] === 'copy-bulk-apply') {
      applyCount++;
      status = 201;
      data = {
        items: body.items.map((item, index: number) => {
          const receipt = prepared.get(item.preview_token)!;
          copied.set(receipt.round_id, receipt.score);
          return { index, ...receipt };
        }),
      };
    } else if (parts[2] === 'rounds' && parts[4] === 'rating' && parts[5] === 'me') {
      const r = parts[3]!;
      if (copied.has(r)) data = { round_id: r, score: copied.get(r) };
      else {
        status = 404;
        data = { code: 'ranking.not_found' };
      }
    } else data = { items: [], next_cursor: null };
  } else if (path.startsWith('/user/wishlist')) data = [];
  else if (path === '/movie/genres' || path === '/movie/genres-with-movies') data = [];
  else if (path === '/statistic/movies')
    data = {
      total_number_of_movies: 0,
      average_rate: 0,
      average_runtime: 0,
      movies_by_gender: {},
      movies_six_months_ago: {},
    };
  else data = {};
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  res.end(JSON.stringify(data));
}).listen(port, '127.0.0.1', () => console.log('Fictional batch-copy fixture ready'));
