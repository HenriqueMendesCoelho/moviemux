import type { WatchlistType } from 'src/core/types/movie-watchlist/WatchlistType';

type ShareableList = Pick<WatchlistType, 'id' | 'shareable'>;

/** Build the canonical route without carrying arbitrary browser query/fragment state. */
export function watchlistShareUrl(
  list: ShareableList | undefined,
  origin: string,
): string | undefined {
  if (list?.shareable !== true || !/^[A-Za-z0-9_-]{1,128}$/.test(list.id)) return undefined;
  try {
    const base = new URL(origin);
    if (!['http:', 'https:'].includes(base.protocol) || base.username || base.password)
      return undefined;
    return new URL(`/movie/watchlist/${list.id}`, base.origin).href;
  } catch {
    return undefined;
  }
}

/** Copy the authorized public URL; defer fallback until rechecking the active context. */
export async function copyWatchlistLink(
  list: ShareableList | undefined,
  stillAllowed: () => boolean,
): Promise<boolean> {
  if (!stillAllowed()) return false;
  const url = watchlistShareUrl(list, window.location.origin);
  if (!url) return false;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      return stillAllowed();
    }
  } catch {
    // Clipboard permission/availability differs across installed browser windows.
  }
  if (!stillAllowed() || typeof document.execCommand !== 'function') return false;
  const focused = document.activeElement;
  const input = document.createElement('textarea');
  input.value = url;
  input.readOnly = true;
  input.tabIndex = -1;
  input.style.position = 'fixed';
  input.style.insetInlineStart = '-9999px';
  input.style.top = '0';
  try {
    document.body.appendChild(input);
    input.select();
    return document.execCommand('copy') && stillAllowed();
  } catch {
    return false;
  } finally {
    input.remove();
    if (focused instanceof HTMLElement && focused.isConnected)
      focused.focus({ preventScroll: true });
  }
}
