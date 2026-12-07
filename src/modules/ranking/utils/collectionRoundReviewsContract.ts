import { ratingCommentProjection } from './ratingComment';
import { avatarForVisibleName } from '../../profile/avatar/visibleProjection';
import { badgeForVisibleName, type BadgeProjection } from '../../progression/utils/badgeProjection';
const id = /^[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}$/;
export type Review = {
  public_code: string;
  display_name: string | null;
  progression_badge?: BadgeProjection;
  avatar_url?: string;
  deleted: boolean;
  own: boolean;
  score: number | null;
  comment?: string | null;
  created_at: string;
  updated_at: string | null;
};
export type ReviewPage = {
  round_id: string;
  revealed: boolean | null;
  items: Review[];
  total: number;
};
function check(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid review projection');
}
function obj(v: unknown) {
  check(v && typeof v === 'object' && !Array.isArray(v));
  return v as Record<string, unknown>;
}
export function reviewPage(v: unknown, round: string): ReviewPage {
  const x = obj(v);
  check(
    x.round_id === round &&
      (typeof x.revealed === 'boolean' || x.revealed === null) &&
      Array.isArray(x.items) &&
      x.items.length <= 100 &&
      typeof x.total === 'number' &&
      Number.isSafeInteger(x.total) &&
      x.total >= x.items.length,
  );
  if (x.revealed !== true) check(x.items.length === 0 && x.total === 0);
  const items = x.items.map((value) => {
    const y = obj(value);
    check(
      typeof y.public_code === 'string' &&
        id.test(y.public_code) &&
        (y.display_name === null ||
          (typeof y.display_name === 'string' && !y.display_name.includes('@'))) &&
        typeof y.deleted === 'boolean' &&
        typeof y.own === 'boolean' &&
        (y.score === null || Number.isSafeInteger(y.score)) &&
        typeof y.created_at === 'string' &&
        Number.isFinite(Date.parse(y.created_at)) &&
        (y.updated_at === null ||
          (typeof y.updated_at === 'string' && Number.isFinite(Date.parse(y.updated_at)))),
    );
    const badge = badgeForVisibleName(y.progression_badge, y.display_name, y.deleted === true);
    const avatar = avatarForVisibleName(y.avatar_url, y.display_name, y.deleted === true);
    return {
      ...(badge ? { progression_badge: badge } : {}),
      ...(avatar ? { avatar_url: avatar } : {}),
      public_code: y.public_code,
      display_name: y.display_name,
      deleted: y.deleted,
      own: y.own,
      score: y.score,
      ...ratingCommentProjection(y.comment),
      created_at: y.created_at,
      updated_at: y.updated_at,
    } as Review;
  });
  return {
    round_id: round,
    revealed: x.revealed,
    items,
    total: x.total as number,
  };
}
export const reviewOrders = ['NAME_ASC', 'NAME_DESC', 'SCORE_DESC', 'UPDATED_DESC'] as const;
export type ReviewOrder = (typeof reviewOrders)[number];
export type OwnStatus = {
  round_id: string;
  present: boolean;
  score: number | null;
  recoverableUntil?: string | null;
  comment?: string | null;
};
export function ownStatus(value: unknown, round: string): OwnStatus {
  const v = obj(value);
  check(
    v.round_id === round &&
      typeof v.present === 'boolean' &&
      (v.score === null || Number.isSafeInteger(v.score)) &&
      (v.present === true || (v.score === null && (v.comment === undefined || v.comment === null))),
  );
  const recovery = v.recoverable_until !== undefined ? v.recoverable_until : v.recoverableUntil;
  check(
    recovery === undefined ||
      recovery === null ||
      (v.present === false &&
        typeof recovery === 'string' &&
        Number.isFinite(Date.parse(recovery))),
  );
  return {
    round_id: round,
    present: v.present,
    score: v.score as number | null,
    ...ratingCommentProjection(v.comment),
    ...(recovery !== undefined ? { recoverableUntil: recovery as string | null } : {}),
  };
}

export type Participant = Pick<Review, 'public_code' | 'display_name' | 'deleted' | 'own'>;
export type ParticipationPage = {
  round_id: string;
  revealed: boolean | null;
  items: Participant[];
  total: number;
};

export function participationPage(v: unknown, round: string): ParticipationPage {
  const x = obj(v);
  check(
    Object.keys(x).length === 4 &&
      x.round_id === round &&
      (typeof x.revealed === 'boolean' || x.revealed === null) &&
      Array.isArray(x.items) &&
      x.items.length <= 50 &&
      typeof x.total === 'number' &&
      Number.isSafeInteger(x.total) &&
      x.total >= x.items.length,
  );
  if (x.revealed !== false) check(x.items.length === 0 && x.total === 0);
  const seen = new Set<string>();
  const items = x.items.map((value) => {
    const y = obj(value);
    check(
      Object.keys(y).length === 4 &&
        typeof y.public_code === 'string' &&
        id.test(y.public_code) &&
        !seen.has(y.public_code) &&
        (y.display_name === null ||
          (typeof y.display_name === 'string' && !y.display_name.includes('@'))) &&
        typeof y.deleted === 'boolean' &&
        typeof y.own === 'boolean',
    );
    seen.add(y.public_code);
    return {
      public_code: y.public_code,
      display_name: y.display_name,
      deleted: y.deleted,
      own: y.own,
    } as Participant;
  });
  return { round_id: round, revealed: x.revealed, items, total: x.total as number };
}
