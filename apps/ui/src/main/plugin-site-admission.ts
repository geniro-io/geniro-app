import type { DaemonHandle } from '../shared/contracts';

/**
 * Whether an approved plugin that is switched on names this host and port, asked
 * of the daemon for every connection and never remembered. Anything but a clear
 * yes is a no: no daemon, a failed request, an answer that does not parse.
 *
 * TWIN PARSER: `GET /v1/plugins/sites/admits` of the daemon's `v1/plugins`.
 */
export async function daemonAdmitsSite(
  handle: DaemonHandle | null,
  host: string,
  port: number,
  signal: AbortSignal,
): Promise<boolean> {
  return (
    handle !== null &&
    siteAdmitted(
      `http://${handle.host}:${handle.port}`,
      { authorization: `Bearer ${handle.token}` },
      host,
      port,
      signal,
    )
  );
}

/** The same question to the daemon behind `origin`, this Mac's or another machine's. */
export async function siteAdmitted(
  origin: string,
  headers: Record<string, string>,
  host: string,
  port: number,
  signal: AbortSignal,
): Promise<boolean> {
  const query = new URLSearchParams({ host, port: String(port) }).toString();
  try {
    const res = await fetch(`${origin}/v1/plugins/sites/admits?${query}`, {
      headers,
      signal,
    });
    if (!res.ok) {
      return false;
    }
    const body: unknown = await res.json();
    return (
      typeof body === 'object' &&
      body !== null &&
      'admitted' in body &&
      body.admitted === true
    );
  } catch {
    return false;
  }
}
