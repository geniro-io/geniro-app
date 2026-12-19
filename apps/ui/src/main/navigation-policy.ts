import type { WebContents } from 'electron';

/**
 * Keeps a window's top frame on its renderer document: a navigation or a
 * redirect anywhere else is refused.
 */
export function pinTopFrame(
  contents: Pick<WebContents, 'on' | 'getURL'>,
): void {
  contents.on('will-navigate', (event, url) => {
    if (!isAllowedTopFrameNavigation(url, contents.getURL())) {
      event.preventDefault();
    }
  });
  contents.on('will-redirect', (event, url) => {
    if (!isAllowedTopFrameNavigation(url, contents.getURL())) {
      event.preventDefault();
    }
  });
}

/**
 * Keep the top frame on the renderer document. `URL.origin` is not sufficient
 * for packaged builds because every `file:` URL has the opaque origin "null".
 */
export function isAllowedTopFrameNavigation(
  targetUrl: string,
  currentUrl: string,
): boolean {
  try {
    const target = new URL(targetUrl);
    const current = new URL(currentUrl);
    if (current.protocol === 'file:') {
      return (
        target.protocol === 'file:' &&
        target.host === current.host &&
        target.pathname === current.pathname
      );
    }
    return target.origin === current.origin;
  } catch {
    return false;
  }
}
