/** One entry of `sites`, read: which host, over what, on which port. */
export interface PluginSite {
  /** The entry as the file writes it. */
  entry: string;
  /** Written with `http://`: not encrypted. */
  plain: boolean;
  /** `*.` stood in front: any address under `host`. */
  wildcard: boolean;
  host: string;
  port: number | null;
}

export type PluginSiteRead =
  { ok: true; site: PluginSite } | { ok: false; error: string };

const ENTRY =
  /^(?<scheme>http:\/\/)?(?<star>\*\.)?(?<host>[a-z0-9_-]+(?:\.[a-z0-9_-]+)*)(?::(?<port>\d{1,5}))?$/;

/** The address as the URL parser reads it, so `127.1` and `0x7f000001` read as what they reach. */
function canonicalHost(host: string): string | null {
  try {
    return new URL(`http://${host}/`).hostname;
  } catch {
    return null;
  }
}

export function isLoopbackHost(host: string): boolean {
  const canonical = canonicalHost(host);
  return (
    canonical === null ||
    canonical === 'localhost' ||
    canonical.endsWith('.localhost') ||
    canonical === '0.0.0.0' ||
    /^127(?:\.\d{1,3}){3}$/.test(canonical)
  );
}

function refusal(entry: string): string {
  if (entry === '*' || entry === 'http://*') {
    return 'a bare * names every site; name each site';
  }
  if (/^https:\/\//i.test(entry)) {
    return 'leave https:// out: a host alone means https';
  }
  if (entry.includes('@')) {
    return 'an address with a user name is not allowed';
  }
  if (/^(?:http:\/\/)?[^/]+\/./.test(entry) || entry.endsWith('/')) {
    return 'name the host alone, without a path';
  }
  return 'must be a host name such as api.github.com, *.example.com or grafana.example.com:3000';
}

export function readPluginSite(entry: string): PluginSiteRead {
  const match = ENTRY.exec(entry.toLowerCase());
  const { scheme, star, host = '', port } = match?.groups ?? {};
  if (match === null) {
    return { ok: false, error: refusal(entry) };
  }
  if (isLoopbackHost(host)) {
    return {
      ok: false,
      error:
        'an address of this Mac itself is not allowed; let the command bring that data',
    };
  }
  if (star !== undefined && !host.includes('.')) {
    return { ok: false, error: '*. needs at least two names after it' };
  }
  if (star !== undefined && /(?:^|\.)(?:\d+|0x[0-9a-f]*)$/.test(host)) {
    return { ok: false, error: '*. stands before a name, never a number' };
  }
  const number = port === undefined ? null : Number(port);
  if (number !== null && (number < 1 || number > 65_535)) {
    return { ok: false, error: 'the port must be from 1 to 65535' };
  }
  return {
    ok: true,
    site: {
      entry,
      plain: scheme !== undefined,
      wildcard: star !== undefined,
      host,
      port: number,
    },
  };
}

/** The sites of a list that has been checked already; an entry that does not read is left out. */
export function pluginSites(entries: readonly string[]): PluginSite[] {
  return entries.flatMap((entry) => {
    const read = readPluginSite(entry);
    return read.ok ? [read.site] : [];
  });
}

/** Whether one of the sites is this host and port. */
export function sitesAdmit(
  sites: readonly PluginSite[],
  host: string,
  port: number,
): boolean {
  const asked = host.toLowerCase();
  return sites.some(
    (site) =>
      (site.port ?? (site.plain ? 80 : 443)) === port &&
      (site.wildcard ? asked.endsWith(`.${site.host}`) : asked === site.host),
  );
}

function sourceOf(site: PluginSite, scheme: string): string {
  return `${scheme}://${site.wildcard ? '*.' : ''}${site.host}${site.port === null ? '' : `:${site.port}`}`;
}

/** The sources a page's policy lets it load pictures, sound and fonts from. */
export function siteSources(sites: readonly PluginSite[]): string[] {
  return sites.map((site) => sourceOf(site, site.plain ? 'http' : 'https'));
}

/** {@link siteSources} and each site's WebSocket twin. */
export function siteConnectSources(sites: readonly PluginSite[]): string[] {
  return sites.flatMap((site) => [
    sourceOf(site, site.plain ? 'http' : 'https'),
    sourceOf(site, site.plain ? 'ws' : 'wss'),
  ]);
}
