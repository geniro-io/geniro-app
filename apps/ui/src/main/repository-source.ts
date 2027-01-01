const BY_SCHEME =
  /^(https?|ssh|git):\/\/(?:([^@/]*)@)?([^/:]+)(:\d+)?\/(.+)$/iu;
const SCP_LIKE = /^([^@/\s:]+)@([^:/\s]+):(?!\/\/)(.+)$/u;

/** A remote another machine can be told. The password or the key some addresses carry is left out; a folder or a file is no address. */
export function withoutLogin(remote: string | null): string | null {
  const [, scheme, login, host, port = '', path] =
    BY_SCHEME.exec(remote ?? '') ?? [];
  if (scheme !== undefined) {
    const user =
      scheme.toLowerCase() === 'ssh' && login !== undefined
        ? `${login.replace(/:.*$/u, '')}@`
        : '';
    return `${scheme.toLowerCase()}://${user}${host}${port}/${path?.replace(/[?#].*$/u, '')}`;
  }
  return SCP_LIKE.test(remote ?? '') ? remote : null;
}

/** The hosts known to serve one repository over HTTPS and SSH alike, whatever the case of its name. */
const ONE_REPOSITORY_HOSTS = new Set([
  'github.com',
  'gitlab.com',
  'bitbucket.org',
]);
const DEFAULT_PORTS: Readonly<Record<string, string>> = {
  https: ':443',
  http: ':80',
  ssh: ':22',
  git: ':9418',
};

/**
 * One name for a repository. On a host of the user's own another port, scheme
 * or login may be another service with a repository of the same name, so there
 * only the same address is the same repository.
 */
export function repositoryKeyOf(remote: string | null): string | null {
  const address = addressOf(remote);
  if (address === null) {
    return null;
  }
  const { scheme, login, host, port, path, fromHome } = address;
  return isOneRepositoryHost(address)
    ? `${host}/${path}`.toLowerCase()
    : `${scheme}://${login}${host}${port}/${fromHome ? '~/' : ''}${path}`;
}

/** The addresses the same repository answers at: a machine may be let in by one and not by the other. */
export function addressesOf(remote: string): string[] {
  const address = addressOf(remote);
  if (address === null || !isOneRepositoryHost(address)) {
    return [remote];
  }
  return [
    ...new Set([
      remote,
      `https://${address.host}/${address.path}.git`,
      `git@${address.host}:${address.path}.git`,
    ]),
  ];
}

/**
 * Where a repository named by SSH is on a GitLab, or null for any other address:
 * its path there, and the one address both forms of SSH come to, login and port
 * with it, since a GitLab knows no home folders.
 */
export function sshPlaceOf(
  remote: string,
): { path: string; address: string } | null {
  const place = addressOf(remote);
  if (place?.scheme !== 'ssh') {
    return null;
  }
  const { login, host, port } = place;
  const path = place.path.replace(/\.git$/u, '');
  return { path, address: `${login}${host}${port}/${path}` };
}

interface Address {
  scheme: string;
  /** With its `@`; SSH alone tells one user's folders from another's by it. */
  login: string;
  host: string;
  /** With its colon; empty for the scheme's own. */
  port: string;
  /** With no leading `/` or `~/`. */
  path: string;
  /** `host:x` counts from the login's home and `ssh://host/x` from the root; `~` says home in either. */
  fromHome: boolean;
}

function isOneRepositoryHost({
  host,
  port,
}: Pick<Address, 'host' | 'port'>): boolean {
  return port === '' && ONE_REPOSITORY_HOSTS.has(host);
}

function addressOf(remote: string | null): Address | null {
  const byScheme = BY_SCHEME.exec(remote ?? '');
  const scpLike = SCP_LIKE.exec(remote ?? '');
  const scheme = byScheme?.[1]?.toLowerCase() ?? 'ssh';
  const login = byScheme === null ? scpLike?.[1] : byScheme[2];
  const host = (byScheme?.[3] ?? scpLike?.[2])?.toLowerCase();
  const port = byScheme?.[4] ?? '';
  const named = (byScheme?.[5] ?? scpLike?.[3])
    ?.replace(/[?#].*$/u, '')
    .replace(/\/+$/u, '');
  if (host === undefined || named === undefined) {
    return null;
  }
  const fromHome =
    scheme === 'ssh' &&
    (byScheme === null ? !named.startsWith('/') : named.startsWith('~'));
  const path = named.replace(fromHome ? /^~\//u : /^\/+/u, '');
  if (path === '') {
    return null;
  }
  const address = {
    scheme,
    login:
      scheme === 'ssh' && login !== undefined
        ? `${login.replace(/:.*$/u, '')}@`
        : '',
    host,
    port: port === DEFAULT_PORTS[scheme] ? '' : port,
    path,
    fromHome,
  };
  // Elsewhere `shelf` and `shelf.git` may be two folders beside each other.
  return isOneRepositoryHost(address)
    ? { ...address, path: path.replace(/\.git$/u, '') }
    : address;
}
