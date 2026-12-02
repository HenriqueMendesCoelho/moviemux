import { AVATAR_INPUT_LIMIT, validateAvatarFile } from '../../modules/profile/avatar/contract';

export const COVER_INPUT_LIMIT = AVATAR_INPUT_LIMIT;
export const COVER_OUTPUT_LIMIT = 51_200;
export const COVER_WIDTH = 960;
export const COVER_HEIGHT = 540;
export type CoverKind = 'collection' | 'watchlist';
export type CoverState = { enabled: boolean; editable: boolean; version: string | null };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const isCoverId = (id: unknown): id is string => typeof id === 'string' && uuid.test(id);
export const coverEnabled = (flag: unknown) => flag === true || flag === 'true';
export function coverState(value: unknown): CoverState | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const row = value as Record<string, unknown>;
  if (
    Object.keys(row).length !== 3 ||
    typeof row.enabled !== 'boolean' ||
    typeof row.editable !== 'boolean' ||
    !(row.version === null || isCoverId(row.version)) ||
    (!row.enabled && (row.editable || row.version !== null))
  )
    return;
  return { enabled: row.enabled, editable: row.editable, version: row.version };
}
export function coverPath(kind: CoverKind, id: string, image = false) {
  if (!isCoverId(id) || !['collection', 'watchlist'].includes(kind))
    throw new Error('Invalid cover scope');
  return '/media-cover/' + kind + '/' + id + (image ? '/image' : '');
}
export function publicCoverPath(id: string, token?: string) {
  if (token) return '/public/media-cover/shared/image';
  if (!isCoverId(id)) throw new Error('Invalid collection scope');
  return '/public/media-cover/' + id + '/image';
}
export const validCoverFile = validateAvatarFile;
export function validCoverJpeg(bytes: Uint8Array) {
  return (
    bytes.length >= 4 &&
    bytes.length <= COVER_OUTPUT_LIMIT &&
    bytes[0] === 255 &&
    bytes[1] === 216 &&
    bytes[2] === 255 &&
    bytes[bytes.length - 2] === 255 &&
    bytes[bytes.length - 1] === 217
  );
}
