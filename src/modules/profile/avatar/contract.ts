export const AVATAR_INPUT_LIMIT = 1_000_000;
export const AVATAR_OUTPUT_LIMIT = 65_536;
export const AVATAR_MAX_DIMENSION = 4096;
export const AVATAR_MAX_PIXELS = 16_000_000;
export const AVATAR_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/avif',
  'image/gif',
  'image/bmp',
] as const;
export type AvatarMime = (typeof AVATAR_MIME_TYPES)[number];
export const AVATAR_ACCEPT = AVATAR_MIME_TYPES.join(',') + ',.jpg,.jpeg,.png,.webp,.avif,.gif,.bmp';
const pathPattern = /^\/avatars\/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const avatarFeatureEnabled = (value: unknown) => value === true || value === 'true';
export const isAvatarPath = (value: unknown): value is string =>
  typeof value === 'string' && pathPattern.test(value);
export function avatarProjection(value: unknown): string | null | undefined {
  if (value === null) return null;
  if (isAvatarPath(value)) return value;
}
export function avatarSource(value: unknown): string | undefined {
  return isAvatarPath(value) ? '/api' + value : undefined;
}
export interface AvatarState {
  enabled: boolean;
  avatar_url: string | null;
}
export function readAvatarState(value: unknown): AvatarState | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const row = value as Record<string, unknown>;
  if (
    Object.keys(row).length !== 2 ||
    !Object.hasOwn(row, 'enabled') ||
    !Object.hasOwn(row, 'avatar_url') ||
    typeof row.enabled !== 'boolean'
  )
    return;
  const avatar = avatarProjection(row.avatar_url);
  if (avatar === undefined || (!row.enabled && avatar !== null)) return;
  return { enabled: row.enabled, avatar_url: avatar };
}
export const isAvatarMime = (value: unknown): value is AvatarMime =>
  typeof value === 'string' && (AVATAR_MIME_TYPES as readonly string[]).includes(value);
const extensionMime: Record<string, AvatarMime> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  gif: 'image/gif',
  bmp: 'image/bmp',
};
export type AvatarFileValidation = { mime: AvatarMime } | { error: 'size' | 'type' };
export function validateAvatarFile(
  file: Pick<File, 'name' | 'size' | 'type'>,
): AvatarFileValidation {
  if (!Number.isSafeInteger(file.size) || file.size <= 0 || file.size > AVATAR_INPUT_LIMIT)
    return { error: 'size' };
  let mime = file.type.toLowerCase();
  if (mime === 'image/x-ms-bmp') mime = 'image/bmp';
  if (!mime || mime === 'application/octet-stream') {
    const suffix = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase();
    mime = suffix ? (extensionMime[suffix] ?? '') : '';
  }
  return isAvatarMime(mime) ? { mime } : { error: 'type' };
}
export function validAvatarDimensions(width: number, height: number) {
  return (
    Number.isSafeInteger(width) &&
    Number.isSafeInteger(height) &&
    width > 0 &&
    height > 0 &&
    width <= AVATAR_MAX_DIMENSION &&
    height <= AVATAR_MAX_DIMENSION &&
    width * height <= AVATAR_MAX_PIXELS
  );
}
