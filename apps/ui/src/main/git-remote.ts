/** Hosts that only carry git over SSH for a host with another name. */
const SSH_HOSTS: Record<string, string> = {
  'ssh.github.com': 'github.com',
  'altssh.gitlab.com': 'gitlab.com',
};

export interface GitRemote {
  /** Lower-cased, with the port of an http address only: an SSH port says nothing of the web host. */
  host: string;
  /** Without `.git` and its slashes, as written. */
  path: string;
}

/** The host and repository path of a remote's address, or null for a path on this Mac and anything git alone understands. */
export function parseGitRemote(address: string): GitRemote | null {
  const url =
    /^([a-z][a-z0-9+.-]*):\/\/(?:[^@/]+@)?([^/:]+)(:\d+)?\/(.+)$/iu.exec(
      address,
    );
  const scp =
    url === null
      ? /^(?:[^@:/\s]+@)?([^@:/\s]+):(?!:|\/\/)(.+)$/u.exec(address)
      : null;
  const [host, port, path] =
    url === null
      ? [scp?.[1], undefined, scp?.[2]]
      : [url[2], /^https?$/iu.test(url[1] ?? '') ? url[3] : undefined, url[4]];
  const repository = path?.replace(/^\/+/u, '').replace(/(?:\.git)?\/*$/u, '');
  if (host === undefined || !repository) {
    return null;
  }
  const named = host.toLowerCase();
  return {
    host: `${SSH_HOSTS[named] ?? named}${port ?? ''}`,
    path: repository,
  };
}
