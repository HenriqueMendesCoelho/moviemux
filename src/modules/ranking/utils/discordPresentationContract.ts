export type DiscordPresentation = {
  role_id: string | null;
  bot_name: string | null;
};

/** Only the two presentation fields can cross this boundary, never credentials. */
export function discordPresentation(value: unknown): DiscordPresentation {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Error('Invalid Discord presentation');
  const data = value as Record<string, unknown>;
  if (
    Object.keys(data).length !== 2 ||
    !Object.hasOwn(data, 'role_id') ||
    !Object.hasOwn(data, 'bot_name')
  )
    throw new Error('Invalid Discord presentation');
  const role = data.role_id;
  const name = data.bot_name;
  if (
    role !== null &&
    (typeof role !== 'string' || role.length < 17 || role.length > 20 || /[^0-9]/.test(role))
  )
    throw new Error('Invalid Discord presentation role');
  if (
    name !== null &&
    (typeof name !== 'string' ||
      !name.trim() ||
      Array.from(name).length > 80 ||
      /[\p{Cc}\p{Cs}]/u.test(name))
  )
    throw new Error('Invalid Discord presentation name');
  return { role_id: role, bot_name: name };
}
