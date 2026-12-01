const SHORT_LINK_MAX = 48;
const MIN_SEGMENT_KEPT = 8;

/**
 * The visible text of a link whose text is its own address, at most about
 * {@link SHORT_LINK_MAX} characters: the host, a separator and the last path
 * segment (its middle cut when it alone runs long), or the host and a
 * separator when only a query or a hash makes it long. Any other text, a short
 * address or a bare long host, is returned as it is.
 */
export function shortLinkText(text: string): string {
  if (!/^https?:\/\//.test(text) || text.length <= SHORT_LINK_MAX) {
    return text;
  }
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return text;
  }
  const last = url.pathname.split('/').filter(Boolean).at(-1);
  if (last === undefined) {
    return url.search === '' && url.hash === '' ? text : `${url.host}/…`;
  }
  const short = `${url.host}/…/${last}`;
  if (short.length <= SHORT_LINK_MAX) {
    return short;
  }
  const room = SHORT_LINK_MAX - url.host.length - 4;
  if (room < MIN_SEGMENT_KEPT) {
    return `${url.host}/…`;
  }
  const head = Math.ceil(room / 2);
  return `${url.host}/…/${last.slice(0, head)}…${last.slice(-(room - head))}`;
}
