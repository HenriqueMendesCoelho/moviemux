import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  copyWatchlistLink,
  watchlistShareUrl,
} from '../../src/modules/movie-watchlist/utils/watchlistShareLink';

const list = { id: 'list-1', shareable: true };
const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
const originalCommand = Object.getOwnPropertyDescriptor(document, 'execCommand');
function setClipboard(value: unknown) {
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value });
}
function setCopyCommand(value: unknown) {
  Object.defineProperty(document, 'execCommand', { configurable: true, value });
}
afterEach(() => {
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
  else Reflect.deleteProperty(navigator, 'clipboard');
  if (originalCommand) Object.defineProperty(document, 'execCommand', originalCommand);
  else Reflect.deleteProperty(document, 'execCommand');
  document.body.innerHTML = '';
});

describe('copy shareable watchlist links', () => {
  it('uses the canonical path only and does not accept private or malformed identifiers', () => {
    expect(watchlistShareUrl(list, 'https://moviemux.com/other?token=secret#x')).toBe(
      'https://moviemux.com/movie/watchlist/list-1',
    );
    expect(
      watchlistShareUrl({ ...list, shareable: false }, 'https://moviemux.com'),
    ).toBeUndefined();
    expect(
      watchlistShareUrl({ ...list, id: 'x?token=secret' }, 'https://moviemux.com'),
    ).toBeUndefined();
    expect(
      watchlistShareUrl({ ...list, id: '../private' }, 'https://moviemux.com'),
    ).toBeUndefined();
    expect(watchlistShareUrl(list, 'https://username:secret@moviemux.com')).toBeUndefined();
  });
  it('copies only if the active list is still shareable', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    setClipboard({ writeText });
    expect(await copyWatchlistLink(list, () => true)).toBe(true);
    expect(writeText).toHaveBeenCalledWith(
      new URL('/movie/watchlist/list-1', window.location.origin).href,
    );
    expect(await copyWatchlistLink({ ...list, shareable: false }, () => true)).toBe(false);
    expect(await copyWatchlistLink(list, () => false)).toBe(false);
    expect(writeText).toHaveBeenCalledTimes(1);
  });
  it('uses and cleans up fallback after a rejected clipboard write', async () => {
    setClipboard({ writeText: vi.fn().mockRejectedValue(new Error('unsupported')) });
    const command = vi.fn(() => {
      expect(document.querySelector('textarea')?.value).toBe(
        new URL('/movie/watchlist/list-1', window.location.origin).href,
      );
      return true;
    });
    setCopyCommand(command);
    const button = document.createElement('button');
    document.body.appendChild(button);
    button.focus();
    expect(await copyWatchlistLink(list, () => true)).toBe(true);
    expect(command).toHaveBeenCalledWith('copy');
    expect(document.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(button);
  });
  it('does not retry a stale route or report failed fallback as success', async () => {
    let current = true;
    setClipboard({
      writeText: vi.fn(async () => {
        current = false;
        throw new Error('unsupported');
      }),
    });
    const fallback = vi.fn(() => false);
    setCopyCommand(fallback);
    expect(await copyWatchlistLink(list, () => current)).toBe(false);
    expect(fallback).not.toHaveBeenCalled();
    setClipboard(undefined);
    expect(await copyWatchlistLink(list, () => true)).toBe(false);
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(document.querySelector('textarea')).toBeNull();
  });
});
