import {
  normalizeRatingComment,
  ratingCommentProjection,
} from '../../modules/ranking/utils/ratingComment';
import { avatarForVisibleName } from '../../modules/profile/avatar/visibleProjection';
import { badgeForVisibleName } from '../../modules/progression/utils/badgeProjection';
import { tvCapabilities, tvUuid, isScore } from '../../modules/tv/contract';
const hasControl = (value: string) =>
  Array.from(value).some(
    (c) => c.charCodeAt(0) < 32 || (c.charCodeAt(0) >= 127 && c.charCodeAt(0) <= 159),
  );
const U = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})';
const C = '/tv/collections';
const E = C + '/' + U + '/entries/' + U;
const P = E + '/episodes/' + U;
const S = E + '/seasons/' + U;
const T = '/tv/catalog';
type Op =
  | 'search'
  | 'catalog'
  | 'catalogSeason'
  | 'directory'
  | 'create'
  | 'collection'
  | 'admission'
  | 'setAdmission'
  | 'join'
  | 'invite'
  | 'inbox'
  | 'accept'
  | 'members'
  | 'grants'
  | 'entries'
  | 'add'
  | 'seasons'
  | 'sync'
  | 'episodes'
  | 'episode'
  | 'seriesRating'
  | 'seasonRating'
  | 'seriesRate'
  | 'seasonRate'
  | 'seriesReveal'
  | 'seasonReveal'
  | 'reviews'
  | 'rate'
  | 'reveal';
const routes: Array<[string, string, Op, number]> = [
  ['GET', T + '/search', 'search', 200],
  ['GET', T + '/[1-9][0-9]{0,15}', 'catalog', 200],
  ['GET', T + '/[1-9][0-9]{0,15}/seasons/(?:0|[1-9][0-9]{0,8})', 'catalogSeason', 200],
  ['GET', C, 'directory', 200],
  ['POST', C, 'create', 200],
  ['GET', C + '/invitations/incoming', 'inbox', 200],
  ['GET', C + '/' + U, 'collection', 200],
  ['GET', C + '/' + U + '/admission', 'admission', 200],
  ['PUT', C + '/' + U + '/settings/admission', 'setAdmission', 200],
  ['POST', C + '/' + U + '/join', 'join', 204],
  ['POST', C + '/' + U + '/invitations/email', 'invite', 202],
  ['POST', C + '/' + U + '/invitations/' + U + '/accept', 'accept', 204],
  ['GET', C + '/' + U + '/members', 'members', 200],
  ['PUT', C + '/' + U + '/members/' + U + '/capabilities', 'grants', 204],
  ['GET', C + '/' + U + '/entries', 'entries', 200],
  ['POST', C + '/' + U + '/entries/tmdb', 'add', 200],
  ['GET', E + '/seasons', 'seasons', 200],
  ['POST', E + '/seasons/' + U + '/sync', 'sync', 204],
  ['GET', E + '/seasons/' + U + '/episodes', 'episodes', 200],
  ['GET', E + '/rating', 'seriesRating', 200],
  ['GET', E + '/reviews', 'reviews', 200],
  ['PUT', E + '/rating/me', 'seriesRate', 200],
  ['POST', E + '/reveal', 'seriesReveal', 200],
  ['GET', S, 'seasonRating', 200],
  ['GET', S + '/reviews', 'reviews', 200],
  ['PUT', S + '/rating/me', 'seasonRate', 200],
  ['POST', S + '/reveal', 'seasonReveal', 200],
  ['GET', P, 'episode', 200],
  ['GET', P + '/reviews', 'reviews', 200],
  ['PUT', P + '/rating/me', 'rate', 200],
  ['POST', P + '/reveal', 'reveal', 200],
];
export function tvOperation(path: string, method: string) {
  for (const [verb, pattern, op, status] of routes) {
    const match = new RegExp('^' + pattern + '$').exec(path);
    if (verb === method && match) return { op, status, ids: match.slice(1) };
  }
  return null;
}
export function tvQuery(op: Op, input: URLSearchParams) {
  const allowed =
    op === 'search'
      ? ['query', 'page', 'language']
      : ['catalog', 'catalogSeason'].includes(op)
        ? ['language']
        : ['directory', 'entries'].includes(op)
          ? ['after', 'limit']
          : [];
  const result = new URLSearchParams();
  for (const [key, val] of input) {
    if (!allowed.includes(key) || result.has(key)) throw new Error('Invalid query');
    if (key === 'query' && (!val.trim() || Array.from(val.trim()).length > 100 || hasControl(val)))
      throw new Error('Invalid search');
    if (key === 'page' && (!/^[1-9][0-9]{0,2}$/.test(val) || Number(val) > 500))
      throw new Error('Invalid page');
    if (key === 'limit' && (!/^[1-9][0-9]?$/.test(val) || Number(val) > 50))
      throw new Error('Invalid limit');
    if (key === 'after' && !tvUuid.test(val)) throw new Error('Invalid cursor');
    if (key === 'language' && !['pt-BR', 'en-US'].includes(val))
      throw new Error('Invalid language');
    result.set(key, key === 'query' ? val.trim() : val);
  }
  if (op === 'search' && !result.has('query')) throw new Error('Missing query');
  return result.toString();
}
const record = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Expected object');
  return v as Record<string, unknown>;
};
const exact = (v: Record<string, unknown>, keys: string[]) => {
  if (Object.keys(v).length !== keys.length || !keys.every((k) => Object.hasOwn(v, k)))
    throw new Error('Unexpected fields');
};
const admission = (v: unknown) => {
  if (v !== 'OPEN' && v !== 'INVITATION') throw new Error('Invalid admission');
  return v;
};
const capabilities = (v: unknown) => {
  if (
    !Array.isArray(v) ||
    v.length > tvCapabilities.length ||
    new Set(v).size !== v.length ||
    !v.every((x) => tvCapabilities.includes(x))
  )
    throw new Error('Invalid grants');
  return v;
};
const str = (v: unknown, max = 250) => {
  if (typeof v !== 'string' || Array.from(v).length > max) throw new Error('Invalid string');
  return v;
};
const id = (v: unknown) => {
  if (typeof v !== 'string' || !tvUuid.test(v)) throw new Error('Invalid id');
  return v;
};
const num = (v: unknown, min = 0, max = 2147483647) => {
  if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max)
    throw new Error('Invalid number');
  return v;
};
const providerId = (v: unknown) => num(v, 1, Number.MAX_SAFE_INTEGER);
const flag = (v: unknown) => {
  if (typeof v !== 'boolean') throw new Error('Invalid flag');
  return v;
};
const nullable = <T>(v: unknown, parse: (v: unknown) => T): T | null =>
  v === null ? null : parse(v);
const array = <T>(v: unknown, max: number, parse: (v: unknown) => T): T[] => {
  if (!Array.isArray(v) || v.length > max) throw new Error('Invalid list');
  return v.map(parse);
};
const date = (v: unknown) => {
  const s = str(v, 32);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || !Number.isFinite(Date.parse(s)))
    throw new Error('Invalid date');
  return s;
};
const image = (v: unknown) => {
  const s = str(v, 160);
  if (!/^\/[a-zA-Z0-9_.-]+$/.test(s)) throw new Error('Invalid image');
  return s;
};
const score = (v: unknown) => {
  if (!isScore(v)) throw new Error('Invalid score');
  return v;
};
export function tvBody(op: Op, raw: string): string | undefined {
  if (['sync', 'join', 'accept', 'reveal', 'seriesReveal', 'seasonReveal'].includes(op)) {
    if (raw) throw new Error('Unexpected body');
    return undefined;
  }
  if (
    ![
      'create',
      'setAdmission',
      'invite',
      'grants',
      'add',
      'rate',
      'seriesRate',
      'seasonRate',
    ].includes(op)
  ) {
    if (raw) throw new Error('Unexpected body');
    return undefined;
  }
  const v = record(JSON.parse(raw));
  switch (op) {
    case 'create':
      exact(v, ['name', 'admission']);
      if (!str(v.name, 120).trim() || hasControl(v.name as string)) throw new Error('Invalid name');
      admission(v.admission);
      break;
    case 'setAdmission':
      exact(v, ['admission', 'confirm']);
      admission(v.admission);
      if (v.confirm !== true) throw new Error('Confirmation required');
      break;
    case 'invite':
      exact(v, ['email']);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(v.email, 100).trim()))
        throw new Error('Invalid email');
      break;
    case 'grants':
      exact(v, ['capabilities']);
      capabilities(v.capabilities);
      break;
    case 'add':
      exact(v, ['tmdb_id']);
      providerId(v.tmdb_id);
      break;
    case 'rate':
    case 'seriesRate':
    case 'seasonRate':
      exact(v, Object.hasOwn(v, 'comment') ? ['score', 'comment'] : ['score']);
      score(v.score);
      if (Object.hasOwn(v, 'comment')) normalizeRatingComment(v.comment);
      break;
  }
  // Keep the validated raw body so backend strict duplicate/trailing-token validation remains authoritative.
  return raw;
}
function collection(input: unknown) {
  const v = record(input);
  if (v.visibility !== 'PRIVATE') throw new Error('Invalid visibility');
  return {
    collection_id: id(v.collection_id),
    name: str(v.name, 120),
    visibility: 'PRIVATE',
    admission: admission(v.admission),
    owned: flag(v.owned),
    capabilities: capabilities(v.capabilities),
    member_count: num(v.member_count),
  };
}
function series(input: unknown) {
  const v = record(input);
  return {
    tmdb_id: providerId(v.tmdb_id),
    name: str(v.name),
    original_name: nullable(v.original_name, str),
    poster_path: nullable(v.poster_path, image),
    backdrop_path: nullable(v.backdrop_path, image),
    first_air_date: nullable(v.first_air_date, date),
  };
}
function episode(input: unknown) {
  const v = record(input);
  return {
    episode_id: id(v.episode_id),
    episode_number: num(v.episode_number),
    air_date: nullable(v.air_date, date),
    runtime: nullable(v.runtime, num),
    revealed: flag(v.revealed),
    own_score: nullable(v.own_score, score),
  };
}
function ratingSummary(v: Record<string, unknown>) {
  const revealed = flag(v.revealed);
  const avg = (x: unknown) => {
    if (typeof x !== 'number' || !Number.isFinite(x) || x < 0 || x > 10)
      throw new Error('Invalid average');
    return x;
  };
  return {
    own_score: nullable(v.own_score, score),
    ...(Object.hasOwn(v, 'own_comment')
      ? { own_comment: normalizeRatingComment(v.own_comment) }
      : {}),
    revealed,
    can_reveal: flag(v.can_reveal),
    review_count: revealed ? num(v.review_count) : null,
    total_score: revealed ? num(v.total_score) : null,
    average_rating: revealed ? nullable(v.average_rating, avg) : null,
  };
}
function member(input: unknown) {
  const v = record(input);
  const badge = badgeForVisibleName(v.progression_badge, v.display_name);
  const avatar = avatarForVisibleName(v.avatar_url, v.display_name);
  return {
    ...(badge ? { progression_badge: badge } : {}),
    ...(avatar ? { avatar_url: avatar } : {}),
    membership_id: id(v.membership_id),
    display_name: str(v.display_name, 160),
    owned: flag(v.owned),
    capabilities: capabilities(v.capabilities),
  };
}
function page<T>(input: unknown, parse: (v: unknown) => T) {
  const v = record(input);
  return { items: array(v.items, 50, parse), next_cursor: nullable(v.next_cursor, id) };
}
export function tvResponse(
  operation: NonNullable<ReturnType<typeof tvOperation>>,
  status: number,
  input: unknown,
) {
  const { op, ids } = operation;
  if (['sync', 'join', 'accept', 'invite', 'grants'].includes(op)) {
    if (status !== operation.status || input !== null) throw new Error('Invalid empty response');
    return null;
  }
  if (status !== 200 && !(status === 201 && ['create', 'add'].includes(op)))
    throw new Error('Invalid status');
  const checkedId = (value: unknown, expected: string | undefined) => {
    const v = id(value);
    if (expected && v !== expected) throw new Error('Mismatched scope');
    return v;
  };
  switch (op) {
    case 'directory':
      return page(input, collection);
    case 'create':
    case 'collection':
    case 'setAdmission': {
      const v = collection(input);
      checkedId(v.collection_id, ids[0]);
      return v;
    }
    case 'admission': {
      const v = record(input);
      if (v.state !== 'MEMBER' && v.state !== 'NONE') throw new Error('Invalid state');
      return { admission: admission(v.admission), state: v.state };
    }
    case 'inbox': {
      return {
        items: array(input, 50, (item) => {
          const x = record(item);
          return {
            invitation_id: id(x.invitation_id),
            collection_id: id(x.collection_id),
            collection_name: str(x.collection_name, 120),
            expires_at: str(x.expires_at, 40),
          };
        }),
      };
    }
    case 'members':
      return array(input, 5000, member);
    case 'search': {
      const v = record(input);
      return {
        page: num(v.page, 1, 500),
        total_pages: num(v.total_pages, 0, 500),
        items: array(v.items, 20, series),
      };
    }
    case 'catalog': {
      const v = record(input);
      return {
        ...series(v),
        seasons: array(v.seasons, 200, (x) => {
          const s = record(x);
          return {
            tmdb_id: providerId(s.tmdb_id),
            season_number: num(s.season_number),
            episode_count: nullable(s.episode_count, num),
          };
        }),
      };
    }
    case 'catalogSeason': {
      const v = record(input);
      return {
        tmdb_id: providerId(v.tmdb_id),
        season_number: num(v.season_number),
        episodes: array(v.episodes, 500, (x) => {
          const e = record(x);
          return {
            tmdb_id: providerId(e.tmdb_id),
            episode_number: num(e.episode_number),
            air_date: nullable(e.air_date, date),
            runtime: nullable(e.runtime, num),
          };
        }),
      };
    }
    case 'entries':
      return page(input, (x) => {
        const v = record(x);
        return { ...series(v), entry_id: id(v.entry_id), series_id: id(v.series_id) };
      });
    case 'add': {
      const v = record(input);
      return { ...series(v), entry_id: id(v.entry_id), series_id: id(v.series_id) };
    }
    case 'seasons':
      return array(input, 200, (x) => {
        const v = record(x);
        return {
          season_id: id(v.season_id),
          tmdb_id: providerId(v.tmdb_id),
          season_number: num(v.season_number),
          episode_count: nullable(v.episode_count, num),
          synced: flag(v.synced),
        };
      });
    case 'episodes':
      return array(input, 500, episode);
    case 'episode': {
      const v = record(input),
        e = episode(v);
      checkedId(e.episode_id, ids[2]);
      return { ...e, ...ratingSummary(v) };
    }
    case 'seriesRating': {
      const v = record(input);
      return { entry_id: checkedId(v.entry_id, ids[1]), ...ratingSummary(v) };
    }
    case 'seasonRating': {
      const v = record(input);
      return {
        season_id: checkedId(v.season_id, ids[2]),
        season_number: num(v.season_number),
        ...ratingSummary(v),
      };
    }
    case 'reviews': {
      const v = record(input);
      const revealed = flag(v.revealed);
      return {
        revealed,
        reviews: revealed
          ? array(v.reviews, 5000, (x) => {
              const r = record(x);
              const badge = badgeForVisibleName(r.progression_badge, r.display_name);
              const avatar = avatarForVisibleName(r.avatar_url, r.display_name);
              return {
                display_name: str(r.display_name, 160),
                score: score(r.score),
                ...ratingCommentProjection(r.comment),
                ...(badge ? { progression_badge: badge } : {}),
                ...(avatar ? { avatar_url: avatar } : {}),
              };
            })
          : [],
      };
    }
    case 'rate':
    case 'seriesRate':
    case 'seasonRate': {
      const v = record(input);
      const key =
        op === 'seriesRate' ? 'entry_id' : op === 'seasonRate' ? 'season_id' : 'episode_id';
      return { [key]: checkedId(v[key], ids[op === 'seriesRate' ? 1 : 2]), score: score(v.score) };
    }
    case 'reveal':
    case 'seriesReveal':
    case 'seasonReveal': {
      const v = record(input);
      if (v.revealed !== true) throw new Error('Invalid reveal');
      const key =
        op === 'seriesReveal' ? 'entry_id' : op === 'seasonReveal' ? 'season_id' : 'episode_id';
      return { [key]: checkedId(v[key], ids[op === 'seriesReveal' ? 1 : 2]), revealed: true };
    }
  }
}
