import { avatarProjection } from './contract';

/** Only a real visible identity may retain its authenticated media path. */
export function avatarForVisibleName(value: unknown, name: unknown, deleted = false) {
  if (deleted || typeof name !== 'string' || !name.trim() || /[@\p{Cc}\p{Cs}]/u.test(name)) return;
  return avatarProjection(value) ?? undefined;
}
