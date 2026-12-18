/**
 * Loads `url` into `frame` in place of the document it shows, as a load the
 * host starts (one that carries the host's own cookies), adding no history
 * entry. A frame no longer in the page is left alone.
 */
export function reloadFrame(frame: HTMLIFrameElement, url: string): void {
  frame.contentWindow?.location.replace(url);
}
