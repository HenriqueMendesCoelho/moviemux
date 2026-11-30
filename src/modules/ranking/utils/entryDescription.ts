/** Collection-specific note, never canonical film metadata. */
export const ENTRY_DESCRIPTION_LIMIT = 500;

function javaWhitespace(character: string): boolean {
  const code = character.codePointAt(0)!;
  return (code >= 9 && code <= 13) || (code >= 28 && code <= 31) || /\p{Z}/u.test(character);
}

export function normalizeEntryDescription(value: string): string | null {
  // Match Java Character.isWhitespace || Character.isSpaceChar, not JS trim.
  const characters = Array.from(value);
  let first = 0;
  let end = characters.length;
  while (first < end && javaWhitespace(characters[first]!)) first++;
  while (end > first && javaWhitespace(characters[end - 1]!)) end--;
  return characters.slice(first, end).join('') || null;
}

export function isValidEntryDescription(value: string): boolean {
  // Permit deliberate multiline plain text; reject unsafe controls and isolated surrogates before trimming.
  const normalized = normalizeEntryDescription(value) ?? '';
  return (
    Array.from(normalized).length <= ENTRY_DESCRIPTION_LIMIT &&
    !/[\p{Cc}\p{Cs}]/u.test(value.replace(/[\n\r\t]/g, ''))
  );
}
