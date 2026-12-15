/** Locale-independent metadata returned by KIT and the stored film catalog. */
export type LocalizedMovieSynopsis = {
  description?: string | null;
  description_pt_br?: string | null;
  description_en?: string | null;
};

/** Copy only the optional, supported fields. Existing descriptions remain unchanged. */
export function localizedMovieSynopsis(value: Record<string, unknown>): {
  description_pt_br?: string | null;
  description_en?: string | null;
} {
  const result: Pick<LocalizedMovieSynopsis, 'description_pt_br' | 'description_en'> = {};
  for (const key of ['description_pt_br', 'description_en'] as const) {
    const text = value[key];
    if (text === null || typeof text === 'string') result[key] = text;
  }
  return result;
}

/** Display-only selection; never use this value for mutation requests. */
export function movieSynopsis(
  movie: LocalizedMovieSynopsis | null | undefined,
  locale: string,
): string | undefined {
  const variants =
    locale === 'en'
      ? [movie?.description_en, movie?.description_pt_br, movie?.description]
      : [movie?.description_pt_br, movie?.description, movie?.description_en];
  return variants.find((text): text is string => typeof text === 'string' && Boolean(text.trim()));
}
