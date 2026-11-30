const SHORT_LINK_MAX = 48;

/**
 * The visible text of a link whose text is its own address: the host, a
 * separator, then the last path segment, so a long address reads at a glance.
 * Any other text, a short address or one with no path, is returned as it is.
 */
export function shortLinkText(text: string): string {
  if (!/^https?:\/\//.test(text)) {
    return text;
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return text;
  }
  const last = url.pathname.split('/').filter(Boolean).at(-1);
  if (text.length <= SHORT_LINK_MAX || last === undefined) {
    return text;
  }
  return `${url.host}/…/${last}`;
}
