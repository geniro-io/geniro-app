#!/usr/bin/env node
/**
 * GitHub, played by a folder: `~/github/<owner>/<repo>.git` is the repository
 * and `~/github/pulls.json` its pull requests. It answers what Geniro and an
 * agent ask of `gh`, as the owner of everything:
 *
 *   gh pr create --title <t> [--body <b>]   of the branch checked out here
 *   gh pr merge <n> -R <owner>/<repo> --<method> --match-head-commit <sha>
 *   gh api graphql …                        one shape for every query, richer than any asks
 *   gh api repos/…                          no rules and no protection
 *   gh auth login --with-token | status | token | setup-git | logout   the token goes to ~/.config/gh/hosts.yml
 *
 * What the checks of a branch's last commit say is the word in
 * `~/github/checks/<branch>`: SUCCESS (when there is no file), FAILURE or IN_PROGRESS.
 */
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const HUB = join(homedir(), 'github');
const PULLS = join(HUB, 'pulls.json');
const LOGIN = 'stand';
const [group, verb, ...rest] = process.argv.slice(2);
const flag = (name) => rest[rest.indexOf(name) + 1];
const now = () => new Date().toISOString();

const readPulls = () =>
  existsSync(PULLS) ? JSON.parse(readFileSync(PULLS, 'utf8')) : [];
const writePulls = (pulls) =>
  writeFileSync(PULLS, JSON.stringify(pulls, null, 2));
const git = (dir, ...args) =>
  execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trim();
const bare = (slug) => join(HUB, `${slug}.git`);

function refuse(message) {
  process.stderr.write(`${message}\n`);
  process.exit(1);
}

function checkOf(head) {
  const file = join(HUB, 'checks', head.replaceAll('/', '-'));
  const said = existsSync(file) ? readFileSync(file, 'utf8').trim() : 'SUCCESS';
  const running = said === 'IN_PROGRESS';
  return {
    __typename: 'CheckRun',
    databaseId: 1,
    name: 'tests',
    status: running ? said : 'COMPLETED',
    conclusion: running ? null : said,
    detailsUrl: 'https://github.com/checks/1',
    isRequired: true,
    checkSuite: {
      workflowRun: {
        databaseId: 1,
        event: 'pull_request',
        workflow: { name: 'CI' },
      },
    },
  };
}

function rowOf({
  slug,
  number,
  title,
  head,
  base,
  state,
  createdAt,
  updatedAt,
  mergedAt,
  headSha,
}) {
  const oid =
    state === 'OPEN'
      ? git(bare(slug), 'rev-parse', `refs/heads/${head}`)
      : headSha;
  const check = checkOf(head);
  const one = (nodes) => ({
    totalCount: nodes.length,
    pageInfo: { hasNextPage: false, endCursor: null },
    nodes,
  });
  return {
    number,
    title,
    state,
    createdAt,
    updatedAt,
    mergedAt,
    closedAt: mergedAt,
    isDraft: false,
    headRefName: head,
    headRefOid: oid,
    baseRefName: base,
    isCrossRepository: false,
    headRepositoryOwner: { login: slug.split('/')[0] },
    author: { login: LOGIN },
    url: `https://github.com/${slug}/pull/${number}`,
    additions: 1,
    deletions: 0,
    changedFiles: 1,
    mergeable: 'MERGEABLE',
    mergeStateStatus: check.conclusion === 'SUCCESS' ? 'CLEAN' : 'BLOCKED',
    reviewDecision: null,
    viewerCanMergeAsAdmin: true,
    isInMergeQueue: false,
    isMergeQueueEnabled: false,
    viewerDidAuthor: true,
    reviewThreads: one([]),
    latestOpinionatedReviews: one([]),
    commits: {
      nodes: [
        {
          commit: {
            oid,
            statusCheckRollup: {
              state: check.conclusion ?? 'PENDING',
              contexts: one([check]),
            },
            checkSuites: one([
              {
                status: check.status,
                conclusion: check.conclusion,
                workflowRun: { databaseId: 1 },
              },
            ]),
          },
        },
      ],
    },
  };
}

function create() {
  const slug = /([^/:]+\/[^/]+?)(?:\.git)?$/.exec(
    git('.', 'remote', 'get-url', 'origin'),
  )[1];
  const head = git('.', 'branch', '--show-current');
  const pulls = readPulls();
  const number = pulls.length + 1;
  pulls.push({
    slug,
    number,
    title: flag('--title'),
    head,
    base: 'main',
    state: 'OPEN',
    createdAt: now(),
    updatedAt: now(),
    mergedAt: null,
    headSha: null,
  });
  writePulls(pulls);
  process.stdout.write(`https://github.com/${slug}/pull/${number}\n`);
}

function merge() {
  const pulls = readPulls();
  const pull = pulls.find(
    ({ slug, number }) => slug === flag('-R') && number === Number(rest[0]),
  );
  const headSha = git(bare(pull.slug), 'rev-parse', `refs/heads/${pull.head}`);
  if (headSha !== flag('--match-head-commit')) {
    refuse(
      'GraphQL: Head branch was modified. Review and try the merge again. (mergePullRequest)',
    );
  }
  git(bare(pull.slug), 'update-ref', `refs/heads/${pull.base}`, headSha);
  Object.assign(pull, {
    state: 'MERGED',
    mergedAt: now(),
    updatedAt: now(),
    headSha,
  });
  writePulls(pulls);
}

function graphql() {
  const asked = Object.fromEntries(
    rest
      .filter((arg) => arg.includes('='))
      .map((arg) => [
        arg.slice(0, arg.indexOf('=')),
        arg.slice(arg.indexOf('=') + 1),
      ]),
  );
  const slug = `${asked.owner}/${asked.name}`;
  const numbers = [
    ...asked.query.matchAll(/(?:(p\d+): )?pullRequest\(number: (\d+)\)/g),
  ];
  const answers = numbers.map(([, alias, number]) => {
    const pull = readPulls().find(
      (row) => row.slug === slug && row.number === Number(number),
    );
    return [alias ?? 'pullRequest', pull === undefined ? null : rowOf(pull)];
  });
  process.stdout.write(
    JSON.stringify({
      data: {
        viewer: { login: LOGIN },
        repository: {
          viewerPermission: 'ADMIN',
          squashMergeAllowed: true,
          mergeCommitAllowed: true,
          rebaseMergeAllowed: true,
          viewerDefaultMergeMethod: 'SQUASH',
          ...Object.fromEntries(answers),
        },
      },
    }),
  );
}

function auth() {
  const home = join(homedir(), '.config', 'gh');
  const hosts = join(home, 'hosts.yml');
  switch (verb) {
    case 'login':
      mkdirSync(home, { recursive: true });
      writeFileSync(
        hosts,
        `github.com:\n    oauth_token: ${readFileSync(0, 'utf8').trim()}\n    user: ${LOGIN}\n`,
        { mode: 0o600 },
      );
      break;
    case 'status':
      if (!existsSync(hosts)) {
        refuse('You are not logged into any GitHub hosts.');
      }
      break;
    case 'token': {
      if (rest.includes('--user')) {
        refuse('unknown flag: --user');
      }
      const token = existsSync(hosts)
        ? /oauth_token: (\S+)/.exec(readFileSync(hosts, 'utf8'))?.[1]
        : undefined;
      if (token === undefined) {
        refuse('no oauth token found for github.com');
      }
      process.stdout.write(`${token}\n`);
      break;
    }
    case 'setup-git':
      execFileSync('git', [
        'config',
        '--global',
        'credential.https://github.com.helper',
        '!gh auth git-credential',
      ]);
      break;
    case 'logout':
      if (rest.includes('--no-revoke')) {
        refuse('unknown flag: --no-revoke');
      }
      rmSync(hosts, { force: true });
      break;
    default:
      refuse(`this gh is played by a script and does not know: auth ${verb}`);
  }
}

if (group === '--version') {
  process.stdout.write('gh version 2.0.0 (stand)\n');
} else if (group === 'auth') {
  auth();
} else if (group === 'pr' && verb === 'create') {
  create();
} else if (group === 'pr' && verb === 'merge') {
  merge();
} else if (group === 'api' && verb === 'graphql') {
  graphql();
} else if (group === 'api') {
  process.stdout.write(/\/rules\/branches\//.test(verb) ? '[]' : '{}');
} else {
  refuse(
    `this gh is played by a script and does not know: ${[group, verb].join(' ')}`,
  );
}
