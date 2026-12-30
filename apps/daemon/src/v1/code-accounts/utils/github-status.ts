import type { GithubAccount } from '../code-accounts.types';

const ENTRY =
  /^\s*\S+ (?:(?<verdict>Logged in to|Failed to log in to|Timeout trying to log in to|Token for|Refresh token for)) \S+ account (?<login>\S+)(?: \((?<source>.+)\))?/u;
const ACTIVE = /^\s*- Active account: true$/u;
const SCOPES = /^\s*- Token scopes: (?<scopes>.*)$/u;
/** An expired token `gh` renews by itself on its next call: still a login. */
const RENEWABLE = /^\s*- To refresh it, run /u;

/**
 * The accounts in one `gh auth status --hostname github.com`, in `gh`'s order.
 *
 * Read as text: `--json` came in 2.81, and the words have stood since `gh`
 * learned to keep several accounts in 2.40.
 */
export function parseGithubStatus(output: string): GithubAccount[] {
  const accounts: GithubAccount[] = [];
  for (const line of output.split('\n')) {
    const entry = ENTRY.exec(line)?.groups;
    if (entry?.login !== undefined) {
      accounts.push({
        login: entry.login,
        active: false,
        inFile: entry.source?.endsWith('hosts.yml') ?? false,
        state:
          entry.verdict === 'Logged in to'
            ? 'signed-in'
            : entry.verdict === 'Timeout trying to log in to'
              ? 'unread'
              : 'signed-out',
        workflowScope: null,
      });
      continue;
    }
    const account = accounts.at(-1);
    if (account === undefined) {
      continue;
    }
    if (ACTIVE.test(line)) {
      account.active = true;
    } else if (RENEWABLE.test(line)) {
      account.state = 'signed-in';
    } else {
      const scopes = SCOPES.exec(line)?.groups?.scopes;
      if (scopes !== undefined) {
        account.workflowScope = /\bworkflow\b/u.test(scopes);
      }
    }
  }
  return accounts;
}
