import type { ReleasedArchive } from '../../../utils/released-archive';

const VERSION = '1.141.0';

/** The first `glab` that makes itself git's helper without asking in a terminal. */
export const GLAB_SINCE = [1, 124] as const;

/** The one release of GitLab's own command-line tool Geniro puts on a server, from its project's releases, by the hash it was published with. */
const ARCHIVES: Partial<Record<string, ReleasedArchive>> = {
  x64: {
    url: addressOf('amd64'),
    bytes: 21_869_349,
    sha256: '0147da1669cc0833533cc31d444294a9cac14577637eb181a327383c7a063893',
  },
  arm64: {
    url: addressOf('arm64'),
    bytes: 19_997_855,
    sha256: '0ecd71faac5a744fbf0abd35224d2bda3a008f6211effd7190020c1f461d0e5e',
  },
};

function addressOf(arch: string): string {
  return `https://gitlab.com/gitlab-org/cli/-/releases/v${VERSION}/downloads/glab_${VERSION}_linux_${arch}.tar.gz`;
}

export function glabRelease(
  platform: string,
  arch: string,
): ReleasedArchive | null {
  return platform === 'linux' ? (ARCHIVES[arch] ?? null) : null;
}
