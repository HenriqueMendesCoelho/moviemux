import { milestones, type Milestone } from './progressionContract';

export type BadgeArtwork = {
  milestone: Milestone;
  name: string;
  primary: string;
  shine: string;
  shadow: string;
  field: string;
  silhouette: 'shield' | 'diamond' | 'hexagon' | 'crest' | 'crown';
  motif: string;
};

export const framePaths = {
  shield: 'M60 5 107 22 107 67 Q104 104 60 123 16 104 13 67V22Z',
  hexagon: 'M60 5 110 34v50l-50 40L10 84V34Z',
  crest: 'M60 5 76 13 101 12 109 36v44L92 102 60 124 28 102 11 80V36l8-24 25 1Z',
  diamond: 'M60 3 114 38l-9 53-45 34-45-34L6 38Z',
  crown: 'M60 4 80 13 98 8 108 29 115 43 108 83 94 102 60 126 26 102 12 83 5 43 12 29 22 8 40 13Z',
};

const color = /^#[0-9A-Fa-f]{6}$/;
const name = /^[a-z][a-z0-9-]{0,40}$/;
const path = /^[MmLlHhVvCcSsQqTtAaZz0-9.,+\- \t]+$/;
const pending = new Map<Milestone, Promise<BadgeArtwork | undefined>>();

/** Artwork is public presentation data. Only call this for an earned milestone. */
export async function loadBadgeArtwork(milestone: number): Promise<BadgeArtwork | undefined> {
  if (!milestones.includes(milestone as Milestone)) return;
  const level = milestone as Milestone;
  const existing = pending.get(level);
  if (existing) return existing;
  const request = (async () => {
    try {
      const response = await fetch(`/level-badge-art/${level}.json`, {
        credentials: 'omit',
        redirect: 'error',
      });
      if (!response.ok) return;
      const value: unknown = await response.json();
      return readArtwork(value, level);
    } catch {
      return undefined;
    }
  })();
  pending.set(level, request);
  const result = await request;
  if (!result && pending.get(level) === request) pending.delete(level);
  return result;
}

function readArtwork(value: unknown, milestone: Milestone): BadgeArtwork | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const item = value as Record<string, unknown>;
  if (
    Object.keys(item).length !== 8 ||
    item.milestone !== milestone ||
    typeof item.name !== 'string' ||
    !name.test(item.name) ||
    typeof item.primary !== 'string' ||
    !color.test(item.primary) ||
    typeof item.shine !== 'string' ||
    !color.test(item.shine) ||
    typeof item.shadow !== 'string' ||
    !color.test(item.shadow) ||
    typeof item.field !== 'string' ||
    !color.test(item.field) ||
    typeof item.silhouette !== 'string' ||
    !Object.hasOwn(framePaths, item.silhouette) ||
    typeof item.motif !== 'string' ||
    item.motif.length > 4096 ||
    !path.test(item.motif)
  )
    return;
  return {
    milestone,
    name: item.name,
    primary: item.primary,
    shine: item.shine,
    shadow: item.shadow,
    field: item.field,
    silhouette: item.silhouette as BadgeArtwork['silhouette'],
    motif: item.motif,
  };
}
