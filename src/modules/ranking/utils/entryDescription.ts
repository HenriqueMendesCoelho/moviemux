/** Collection-specific note, never canonical film metadata. */
export const ENTRY_DESCRIPTION_LIMIT = 500;

export function normalizeEntryDescription(value: string): string | null {
  // Matches Java Character.isWhitespace || Character.isSpaceChar without stripping FEFF.
  return (
    value.replace(
      /^[\p{Z}\u0009-\u000d\u001c-\u001f]+|[\p{Z}\u0009-\u000d\u001c-\u001f]+$/gu,
      '',
    ) || null
  );
}

export function isValidEntryDescription(value: string): boolean {
  // Permit deliberate multiline plain text; reject unsafe controls and isolated surrogates.
  const normalized = normalizeEntryDescription(value) ?? '';
  return (
    Array.from(normalized).length <= ENTRY_DESCRIPTION_LIMIT &&
    !/[\p{Cc}\p{Cs}]/u.test(value.replace(/[\n\r\t]/g, ''))
  );
}
