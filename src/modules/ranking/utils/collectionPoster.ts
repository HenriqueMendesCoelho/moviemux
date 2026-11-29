import { tmdbImageUrl } from '~/modules/movie/utils/MovieStateUtils';
export function collectionPoster(value: string | null, configuredBase: string, size = 'w342') {
  if (!value) return '';
  const base = (configuredBase || '').replace(/\/+$/, '');
  const canonical = 'https://image.tmdb.org/t/p';
  const filename = /^([A-Za-z0-9_-]+\.(?:jpg|jpeg|png|webp|avif))$/i;
  const rendition = /^(?:w\d+(?:_and_h\d+_bestv\d+)?|original)\//;
  const relative = filename.exec(value.replace(/^\//, '').replace(rendition, ''));
  if (relative)
    return tmdbImageUrl(
      /^https?:\/\/[^/?#]+(?:\/[^?#]*)?$/i.test(base) ? base : canonical,
      relative[1],
      size,
    );
  for (const origin of [base, canonical, 'http://image.tmdb.org/t/p']) {
    if (!/^https?:\/\//i.test(origin) || !value.startsWith(origin + '/')) continue;
    const path = value.slice(origin.length + 1);
    if (!rendition.test(path)) continue;
    const file = filename.exec(path.replace(rendition, ''));
    if (file)
      return tmdbImageUrl(
        origin.startsWith('http://image.tmdb.org') ? canonical : origin,
        file[1],
        size,
      );
  }
  return '';
}
