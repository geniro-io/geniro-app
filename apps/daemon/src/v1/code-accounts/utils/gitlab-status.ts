import { asRecord } from '../../agents/utils/json-util';
import type { GitlabServer } from '../code-accounts.types';

/** What `glab` says where it has no login at all: it names the command that makes one. */
const NO_LOGIN = /glab auth login/iu;

/** Why a server refused, when the login is the reason rather than the way to it. */
const LOGIN_REFUSED = /\b401\b|no token/iu;

/**
 * The servers in one `glab auth status --all --output json`; null for no
 * answer, `outdated` for a `glab` without that output.
 *
 * TWIN PARSER: `parseAuthStatus` in `apps/ui/src/main/pull-requests-gitlab.ts`.
 */
export function parseGitlabStatus(output: {
  stdout: string;
  stderr: string;
}): GitlabServer[] | 'outdated' | null {
  let hosts: unknown;
  try {
    hosts = asRecord(JSON.parse(output.stdout))?.hosts;
  } catch {
    hosts = undefined;
  }
  if (!Array.isArray(hosts)) {
    const said = `${output.stderr}\n${output.stdout}`;
    return NO_LOGIN.test(said) ? [] : said.trim() === '' ? null : 'outdated';
  }
  return hosts.flatMap((entry): GitlabServer[] => {
    const row = asRecord(entry);
    if (row === null || typeof row.host !== 'string') {
      return [];
    }
    return [
      {
        host: row.host.toLowerCase(),
        login:
          typeof row.user === 'string' && row.user !== '' ? row.user : null,
        state:
          row.state === 'success'
            ? 'signed-in'
            : typeof row.error === 'string' && LOGIN_REFUSED.test(row.error)
              ? 'signed-out'
              : 'unread',
      },
    ];
  });
}
