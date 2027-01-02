/** What `window.open()` and `window.open('')` open before the page sends the window somewhere. */
export function isBlankUrl(url: string): boolean {
  return url === '' || /^about:blank(?:[?#]|$)/.test(url);
}

export function isWebUrl(url: string): boolean {
  try {
    const protocol = new URL(url).protocol;
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

/** The host of an http or https address or origin, else null. */
export function webHostOf(url: string): string | null {
  return isWebUrl(url) ? new URL(url).hostname.toLowerCase() : null;
}
