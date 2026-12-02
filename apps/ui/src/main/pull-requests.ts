import { execFile } from 'node:child_process';
import { homedir } from 'node:os';
import { promisify } from 'node:util';

import type {
  PullRequestAccess,
  PullRequestInfo,
  PullRequestRef,
  PullRequestRefResult,
} from '../shared/contracts';
import {
  type PullRequestHostKind,
  type PullRequestRef as ParsedPullRequestRef,
  pullRequestRefOf,
} from '../shared/pull-request-ref';
import { neutralEnv } from './probe-env';
import { GITHUB_PROVIDER } from './pull-requests-github';
import { GITLAB_PROVIDER } from './pull-requests-gitlab';
import { resolveBinary } from './resolve-binary';

const execFileAsync = promisify(execFile);

/** A `gh` or `glab` call is a round trip to the host, not a local ref read. */
const CLI_TIMEOUT_MS = 15_000;

/**
 * How many pull requests one GraphQL query asks about, by alias, on either host. GitHub counts
 * a pull request's figures on first ask, which measured past
 * {@link CLI_TIMEOUT_MS} for 24 old ones at once, and a timed-out query costs
 * every pull request in it.
 */
const PULL_REQUESTS_PER_QUERY = 10;

/**
 * How many distinct REPOSITORIES one resolve may ask about.
 *
 * Each is a round trip to its host, so the bound is on repositories rather than
 * on pull requests: thirty-one pull requests across six repositories cost six
 * queries.
 */
const REF_REPO_LIMIT = 24;

export interface CliResult {
  stdout: string;
  stderr: string;
}

export interface ProviderContext {
  /**
   * Run the provider's CLI from the user's HOME rather than any checkout: no
   * folder here is the right one, and every query names its repository itself.
   * Never throws; a failed run still carries whatever it printed.
   */
  run: (args: readonly string[]) => Promise<CliResult>;
  perQuery: number;
}

export interface ProviderAnswer {
  pullRequest: PullRequestInfo | null;
  access?: PullRequestAccess;
}

export interface PullRequestProvider {
  kind: PullRequestHostKind;
  /** What to say when this provider's CLI is not on the machine. */
  missing: (ref: ParsedPullRequestRef) => PullRequestAccess;
  /** One answer per ref, in the order given. */
  read: (
    refs: readonly ParsedPullRequestRef[],
    context: ProviderContext,
  ) => Promise<ProviderAnswer[]>;
}

const PROVIDERS: readonly { cli: string; provider: PullRequestProvider }[] = [
  { cli: 'gh', provider: GITHUB_PROVIDER },
  { cli: 'glab', provider: GITLAB_PROVIDER },
];

function cliRunner(binary: string): ProviderContext['run'] {
  return async (args) => {
    try {
      const { stdout, stderr } = await execFileAsync(binary, [...args], {
        cwd: homedir(),
        timeout: CLI_TIMEOUT_MS,
        maxBuffer: 1024 * 1024,
        env: neutralEnv(),
      });
      return { stdout, stderr };
    } catch (err) {
      // `gh api graphql` exits 1 when one alias fails (a deleted pull request)
      // and still prints the data it has for the others.
      const { stdout, stderr } = err as { stdout?: unknown; stderr?: unknown };
      return {
        stdout: typeof stdout === 'string' ? stdout : '',
        stderr: typeof stderr === 'string' ? stderr : '',
      };
    }
  };
}

/** The refs a resolve will actually ask about: a usable number, in the first {@link REF_REPO_LIMIT} repositories. */
function admittedRefs(parsed: readonly ParsedPullRequestRef[]): boolean[] {
  const repositories = new Set<string>();
  return parsed.map((ref) => {
    if (!Number.isSafeInteger(ref.number) || ref.number <= 0) {
      return false;
    }
    const key = `${ref.kind}:${ref.host}/${ref.path}`;
    if (!repositories.has(key) && repositories.size >= REF_REPO_LIMIT) {
      return false;
    }
    repositories.add(key);
    return true;
  });
}

/**
 * Live state for pull requests and merge requests a THREAD opened, addressed by
 * URL rather than by branch.
 *
 * This is the other half of `apps/daemon/.../pull-request-capture.ts`: the
 * daemon knows WHICH ones belong to a thread (it read them out of the agent's
 * own output), and only the host knows what they currently are. Keeping the two
 * apart is deliberate — a title and a state stored at capture time would be a
 * stale second answer beside this one.
 *
 * Addressing by host, path and number is what makes a MULTI-REPOSITORY thread
 * work at all: nothing here has to know where the agent was standing when it
 * ran `gh pr create` — which is unknowable in the general case, since the agent
 * `cd`s inside its own shell commands.
 *
 * GitHub goes through the user's `gh` login and GitLab through their `glab`
 * login; geniro holds neither's token. Each repository is ONE query naming
 * exactly the ones asked about, so a pull request is answered however old it is
 * and however many other threads on screen share its repository.
 *
 * Never throws, on the rule the whole file follows: an absent binary, a
 * logged-out CLI and a repository this account cannot see are all "no answer"
 * about that pull request. The REF still comes back — the thread did open it,
 * and a row that links to it while saying nothing about its state is better
 * than a row that vanishes — and `access` says what is missing when that is the
 * reason.
 */
export async function readPullRequestsByRef(
  refs: readonly PullRequestRef[],
): Promise<PullRequestRefResult[]> {
  const results: PullRequestRefResult[] = refs.map((ref) => ({
    ref,
    pullRequest: null,
  }));
  if (refs.length === 0) {
    return results;
  }
  const parsed = refs.map((ref) => pullRequestRefOf(ref));
  const admitted = admittedRefs(parsed);
  // SEQUENTIAL across the two hosts, as across repositories within one.
  for (const { cli, provider } of PROVIDERS) {
    const indices = parsed.flatMap((ref, at) =>
      ref.kind === provider.kind ? [at] : [],
    );
    if (indices.length === 0) {
      continue;
    }
    const binary = resolveBinary(cli);
    if (binary === null) {
      for (const at of indices) {
        results[at] = {
          ref: refs[at] as PullRequestRef,
          pullRequest: null,
          access: provider.missing(parsed[at] as ParsedPullRequestRef),
        };
      }
      continue;
    }
    const live = indices.filter((at) => admitted[at]);
    if (live.length === 0) {
      continue;
    }
    const answers = await provider
      .read(
        live.map((at) => parsed[at] as ParsedPullRequestRef),
        { run: cliRunner(binary), perQuery: PULL_REQUESTS_PER_QUERY },
      )
      .catch((): ProviderAnswer[] => []);
    live.forEach((at, index) => {
      const answer = answers[index];
      if (answer !== undefined) {
        results[at] = {
          ref: refs[at] as PullRequestRef,
          pullRequest: answer.pullRequest,
          ...(answer.access === undefined ? {} : { access: answer.access }),
        };
      }
    });
  }
  return results;
}
