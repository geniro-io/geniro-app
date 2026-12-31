import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PullRequestRef } from '../shared/contracts';
import { onPlatform } from './__tests__/on-platform';
import type * as ResolveBinary from './resolve-binary';

vi.mock('./code-account-env', async (importOriginal) =>
  (await import('./__tests__/fake-code-accounts')).fakeCodeAccounts(
    importOriginal,
  ),
);

const binary = vi.hoisted(() => ({ missing: false }));

vi.mock('./resolve-binary', async (importOriginal) => {
  const actual = await importOriginal<typeof ResolveBinary>();
  return {
    ...actual,
    resolveBinary: (name: string, override?: string) =>
      binary.missing && name === 'glab'
        ? null
        : actual.resolveBinary(name, override),
  };
});

import { readPullRequestsByRef } from './pull-requests';

vi.setConfig({ testTimeout: 30_000 });

let binDir = '';
let argsLog = '';
let originalPath = '';

const HOST = 'gitlab.example.com';

function installGlabShim(authStatus: string, apiAnswer: string): void {
  writeFileSync(join(binDir, 'api.json'), apiAnswer);
  writeFileSync(join(binDir, 'auth.json'), authStatus);
  writeFileSync(
    join(binDir, 'glab'),
    `#!/bin/sh
printf '%s\\n' "$*" >> "${argsLog}"
if [ "$1" = "auth" ]; then cat "${join(binDir, 'auth.json')}"; exit 1; fi
cat "${join(binDir, 'api.json')}"
`,
    { mode: 0o755 },
  );
  process.env.PATH = `${binDir}:${originalPath}`;
}

const authStatus = (
  hosts: readonly { host: string; state: string; subfolder?: string }[],
): string =>
  JSON.stringify({
    hosts: hosts.map((entry) => ({ subfolder: '', ...entry })),
  });

const glabCalls = (): string[] =>
  readFileSync(argsLog, 'utf8').trim().split('\n').filter(Boolean);

function ref(path: string, number: number, host = HOST): PullRequestRef {
  const cut = path.lastIndexOf('/');
  return {
    owner: path.slice(0, cut),
    repo: path.slice(cut + 1),
    number,
    url: `https://${host}/${path}/-/merge_requests/${number}`,
    kind: 'gitlab',
    host,
    path,
  };
}

function mergeRequest(
  iid: number,
  over: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    mergeRequest: {
      iid: String(iid),
      title: `MR ${iid}`,
      state: 'opened',
      draft: false,
      webUrl: `https://${HOST}/group/web/-/merge_requests/${iid}`,
      sourceBranch: `feat/${iid}`,
      targetBranch: 'main',
      diffHeadSha: 'a'.repeat(40),
      updatedAt: '2026-01-01T00:00:00Z',
      mergedAt: null,
      author: { username: 'someone' },
      headPipeline: { status: 'SUCCESS' },
      sourceProject: { fullPath: 'group/web' },
      diffStatsSummary: { additions: 5, deletions: 2, fileCount: 3 },
      ...over,
    },
  };
}

const answerOf = (aliases: readonly unknown[]): string =>
  JSON.stringify({
    data: Object.fromEntries(aliases.map((alias, at) => [`m${at}`, alias])),
  });

beforeEach(() => {
  binDir = mkdtempSync(join(tmpdir(), 'geniro-glab-'));
  argsLog = join(binDir, 'args.log');
  writeFileSync(argsLog, '');
  originalPath = process.env.PATH ?? '';
  binary.missing = false;
});

afterEach(() => {
  process.env.PATH = originalPath;
  rmSync(binDir, { recursive: true, force: true });
});

describe('readPullRequestsByRef for GitLab', () => {
  it('answers a merge request through one glab api call with paths as variables only', async () => {
    installGlabShim(
      authStatus([{ host: HOST, state: 'success' }]),
      answerOf([mergeRequest(42)]),
    );

    const results = await readPullRequestsByRef([ref('group/web', 42)]);

    const api = glabCalls().filter((call) => call.startsWith('api '));
    expect(api).toHaveLength(1);
    expect(api[0]).toContain(`--hostname ${HOST} graphql`);
    expect(api[0]).toContain('p0=group/web');
    expect(api[0]).toContain('i0=42');
    expect(api[0]).not.toContain('fullPath: "group/web"');
    expect(results[0]?.pullRequest).toMatchObject({
      number: 42,
      state: 'open',
      headRefName: 'feat/42',
      baseRefName: 'main',
      headRefOid: 'a'.repeat(40),
      isCrossRepository: false,
      headRepositoryOwner: 'group',
      author: 'someone',
      added: 5,
      removed: 2,
      changedFiles: 3,
      checks: 'passing',
    });
    expect(results[0]?.access).toBeUndefined();
  });

  it('runs no glab api for a host that is signed out', async () => {
    installGlabShim(
      authStatus([{ host: HOST, state: 'error' }]),
      answerOf([mergeRequest(42)]),
    );

    const results = await readPullRequestsByRef([ref('group/web', 42)]);

    expect(glabCalls().some((call) => call.startsWith('api '))).toBe(false);
    expect(results[0]).toEqual({
      ref: ref('group/web', 42),
      pullRequest: null,
      access: {
        reason: 'signed-out',
        cli: 'glab',
        host: HOST,
        command: ['glab', 'auth', 'login', '--hostname', HOST],
      },
    });
  });

  it('runs no glab api for a host glab does not list at all', async () => {
    installGlabShim(authStatus([]), answerOf([mergeRequest(42)]));

    const results = await readPullRequestsByRef([ref('group/web', 42)]);

    expect(glabCalls().some((call) => call.startsWith('api '))).toBe(false);
    expect(results[0]?.access?.reason).toBe('signed-out');
  });

  it('asks the signed-in host only and compares hosts without case', async () => {
    installGlabShim(
      authStatus([
        { host: 'GitLab.Example.com:8443', state: 'success' },
        { host: 'other.example.com', state: 'error' },
      ]),
      answerOf([mergeRequest(1)]),
    );

    await readPullRequestsByRef([
      ref('group/web', 1, 'gitlab.example.com:8443'),
      ref('group/web', 2, 'other.example.com'),
    ]);

    const api = glabCalls().filter((call) => call.startsWith('api '));
    expect(api).toHaveLength(1);
    expect(api[0]).toContain('--hostname gitlab.example.com:8443');
  });

  it('strips the host subfolder from the project path before querying', async () => {
    installGlabShim(
      authStatus([{ host: HOST, state: 'success', subfolder: '/gitlab' }]),
      answerOf([mergeRequest(42)]),
    );

    await readPullRequestsByRef([ref('gitlab/group/web', 42)]);

    const api = glabCalls().find((call) => call.startsWith('api ')) ?? '';
    expect(api).toContain('p0=group/web');
    expect(api).not.toContain('p0=gitlab/group/web');
  });

  it('batches refs of one host across projects into one query', async () => {
    installGlabShim(
      authStatus([{ host: HOST, state: 'success' }]),
      answerOf([mergeRequest(1), mergeRequest(2), mergeRequest(3)]),
    );

    await readPullRequestsByRef([
      ref('group/web', 1),
      ref('group/sub/api', 2),
      ref('other/app', 3),
    ]);

    const api = glabCalls().filter((call) => call.startsWith('api '));
    expect(api).toHaveLength(1);
    expect(api[0]).toContain('p0=group/web');
    expect(api[0]).toContain('p1=group/sub/api');
    expect(api[0]).toContain('p2=other/app');
    expect(api[0]).toContain('i2=3');
  });

  it('splits a host past the per-query bound into several queries', async () => {
    installGlabShim(
      authStatus([{ host: HOST, state: 'success' }]),
      answerOf([]),
    );

    await readPullRequestsByRef(
      Array.from({ length: 11 }, (_, at) => ref('group/web', at + 1)),
    );

    expect(glabCalls().filter((call) => call.startsWith('api '))).toHaveLength(
      3,
    );
  });

  it.each([
    ['darwin', ['brew', 'install', 'glab']],
    ['linux', null],
  ] as const)(
    'says glab is missing for every GitLab ref when it is not installed: %s',
    async (platform, command) => {
      onPlatform(platform);
      binary.missing = true;

      const results = await readPullRequestsByRef([
        ref('group/web', 1),
        ref('other/app', 2, 'other.example.com'),
      ]);

      expect(results.map((row) => row.access)).toEqual([
        {
          reason: 'cli-missing',
          cli: 'glab',
          host: HOST,
          command,
        },
        {
          reason: 'cli-missing',
          cli: 'glab',
          host: 'other.example.com',
          command,
        },
      ]);
    },
  );

  it.each([
    ['darwin', ['brew', 'upgrade', 'glab']],
    ['linux', null],
  ] as const)(
    'says glab is outdated when its auth status is not JSON: %s',
    async (platform, command) => {
      onPlatform(platform);
      installGlabShim('unknown flag: --output', answerOf([]));

      const results = await readPullRequestsByRef([ref('group/web', 1)]);

      expect(glabCalls().some((call) => call.startsWith('api '))).toBe(false);
      expect(results[0]?.access).toEqual({
        reason: 'outdated-cli',
        cli: 'glab',
        host: HOST,
        command,
      });
    },
  );

  it('asks for the wanted host alone when the status of every host never came, and blames no old glab', async () => {
    const signedIn = authStatus([{ host: HOST, state: 'success' }]);
    installGlabShim(signedIn, answerOf([mergeRequest(1)]));
    writeFileSync(
      join(binDir, 'glab'),
      `#!/bin/sh
printf '%s\\n' "$*" >> "${argsLog}"
case "$*" in
  *--all*) exit 1 ;;
  "auth status --hostname ${HOST} "*) cat "${join(binDir, 'auth.json')}" ;;
  auth*) exit 1 ;;
  *) cat "${join(binDir, 'api.json')}" ;;
esac
`,
      { mode: 0o755 },
    );

    const results = await readPullRequestsByRef([
      ref('group/web', 1),
      ref('group/app', 2, 'gitlab.behind-vpn.example'),
    ]);

    expect(results[0]?.pullRequest?.number).toBe(1);
    expect(results[1]).toMatchObject({ pullRequest: null, unread: 'failed' });
    expect(results.map((row) => row.access)).toEqual([undefined, undefined]);
  });

  it('says the host is signed out when glab has no login at all', async () => {
    installGlabShim(
      'No GitLab instances have been authenticated with glab. Run `glab auth login` to authenticate.',
      answerOf([]),
    );

    const results = await readPullRequestsByRef([ref('group/web', 1)]);

    expect(glabCalls().some((call) => call.startsWith('api '))).toBe(false);
    expect(results[0]?.access).toEqual({
      reason: 'signed-out',
      cli: 'glab',
      host: HOST,
      command: ['glab', 'auth', 'login', '--hostname', HOST],
    });
  });

  it('says there is no access when a signed-in host cannot show the project', async () => {
    installGlabShim(
      authStatus([{ host: HOST, state: 'success' }]),
      answerOf([null]),
    );

    const results = await readPullRequestsByRef([ref('private/app', 2)]);

    expect(results.map((row) => row.access)).toEqual([
      {
        reason: 'no-access',
        cli: 'glab',
        host: HOST,
        path: 'private/app',
        command: null,
      },
    ]);
    expect(results.map((row) => row.pullRequest)).toEqual([null]);
    expect(results.map((row) => row.unread)).toEqual([undefined]);
  });

  it('says the merge request was not found when its project answers with none', async () => {
    installGlabShim(
      authStatus([{ host: HOST, state: 'success' }]),
      answerOf([{ mergeRequest: null }]),
    );

    const results = await readPullRequestsByRef([ref('group/web', 1)]);

    expect(results).toEqual([
      { ref: ref('group/web', 1), pullRequest: null, unread: 'not-found' },
    ]);
  });

  it('says a merge request was not read, not that it was not found, when an error names its path or its field is missing', async () => {
    installGlabShim(
      authStatus([{ host: HOST, state: 'success' }]),
      JSON.stringify({
        data: {
          m0: { mergeRequest: null },
          m1: null,
          m2: {},
          m3: { mergeRequest: null },
        },
        errors: [
          { message: 'Forbidden', path: ['m0', 'mergeRequest'] },
          { message: 'Internal error', path: ['m1'] },
        ],
      }),
    );

    const results = await readPullRequestsByRef([
      ref('group/web', 1),
      ref('group/api', 2),
      ref('group/docs', 3),
      ref('group/site', 4),
    ]);

    expect(
      results.map(({ pullRequest, unread, access }) => ({
        pullRequest,
        unread,
        access: access?.reason,
      })),
    ).toEqual([
      { pullRequest: null, unread: 'failed', access: undefined },
      { pullRequest: null, unread: 'failed', access: undefined },
      { pullRequest: null, unread: 'failed', access: undefined },
      { pullRequest: null, unread: 'not-found', access: undefined },
    ]);
  });

  it('reads every merge request as not read when an error names no path', async () => {
    installGlabShim(
      authStatus([{ host: HOST, state: 'success' }]),
      JSON.stringify({
        data: { m0: { mergeRequest: null } },
        errors: [{ message: 'Timeout' }],
      }),
    );

    const results = await readPullRequestsByRef([ref('group/web', 1)]);

    expect(results.map((row) => row.unread)).toEqual(['failed']);
  });

  it('retries without pipeline and size when an older GitLab refuses those fields', async () => {
    writeFileSync(join(binDir, 'count'), '0');
    installGlabShim(authStatus([{ host: HOST, state: 'success' }]), '');
    writeFileSync(
      join(binDir, 'glab'),
      `#!/bin/sh
printf '%s\\n' "$*" >> "${argsLog}"
if [ "$1" = "auth" ]; then cat "${join(binDir, 'auth.json')}"; exit 0; fi
case "$*" in
  *headPipeline*) echo '{"errors":[{"message":"Field does not exist","extensions":{"code":"undefinedField","typeName":"MergeRequest","fieldName":"headPipeline"}}]}'; exit 1;;
esac
cat "${join(binDir, 'plain.json')}"
`,
      { mode: 0o755 },
    );
    const {
      headPipeline: _p,
      diffStatsSummary: _d,
      ...plain
    } = mergeRequest(42).mergeRequest as Record<string, unknown>;
    writeFileSync(
      join(binDir, 'plain.json'),
      answerOf([{ mergeRequest: plain }]),
    );

    const results = await readPullRequestsByRef([ref('group/web', 42)]);

    const api = glabCalls().filter((call) => call.startsWith('api '));
    expect(api).toHaveLength(2);
    expect(api[1]).not.toContain('headPipeline');
    expect(api[1]).not.toContain('diffStatsSummary');
    expect(results[0]?.pullRequest).toMatchObject({
      number: 42,
      added: null,
      removed: null,
      changedFiles: null,
      checks: null,
    });
    expect(results[0]?.access).toBeUndefined();
  });

  it('keeps pipeline and size for every merge request when one host has more than a query can carry', async () => {
    installGlabShim(authStatus([{ host: HOST, state: 'success' }]), '');
    for (let count = 1; count <= 12; count += 1) {
      writeFileSync(
        join(binDir, `answer-${count}.json`),
        answerOf(
          Array.from({ length: count }, (_, at) => mergeRequest(at + 1)),
        ),
      );
    }
    writeFileSync(
      join(binDir, 'glab'),
      `#!/bin/sh
printf '%s\\n' "$*" >> "${argsLog}"
if [ "$1" = "auth" ]; then cat "${join(binDir, 'auth.json')}"; exit 0; fi
count=$(printf '%s' "$*" | grep -o 'mergeRequest(iid' | wc -l | tr -d ' ')
case "$*" in
  *headPipeline*) cost=28;;
  *) cost=21;;
esac
if [ $((count * cost)) -gt 250 ]; then
  echo '{"errors":[{"message":"Query has complexity of '$((count * cost))', which exceeds max complexity of 250"}]}'
  exit 1
fi
cat "${binDir}/answer-$count.json"
`,
      { mode: 0o755 },
    );

    const results = await readPullRequestsByRef(
      Array.from({ length: 10 }, (_, at) => ref('group/web', at + 1)),
    );

    const api = glabCalls().filter((call) => call.startsWith('api '));
    expect(api.every((call) => call.includes('headPipeline'))).toBe(true);
    expect(results.map((row) => row.pullRequest?.added)).toEqual(
      Array.from({ length: 10 }, () => 5),
    );
    expect(results.map((row) => row.pullRequest?.checks)).toEqual(
      Array.from({ length: 10 }, () => 'passing'),
    );
  });

  it.each([
    ['opened', 'open'],
    ['locked', 'open'],
    ['merged', 'merged'],
    ['closed', 'closed'],
  ])('reads a %s merge request as %s', async (state, expected) => {
    installGlabShim(
      authStatus([{ host: HOST, state: 'success' }]),
      answerOf([mergeRequest(1, { state, mergedAt: '2026-01-02T00:00:00Z' })]),
    );

    const [result] = await readPullRequestsByRef([ref('group/web', 1)]);

    expect(result?.pullRequest?.state).toBe(expected);
    expect(result?.pullRequest?.mergedAt).toBe(
      expected === 'merged' ? '2026-01-02T00:00:00Z' : undefined,
    );
  });

  it.each([
    ['SUCCESS', 'passing'],
    ['RUNNING', 'running'],
    ['PENDING', 'running'],
    ['CREATED', 'running'],
    ['PREPARING', 'running'],
    ['WAITING_FOR_RESOURCE', 'running'],
    ['WAITING_FOR_CALLBACK', 'running'],
    ['SCHEDULED', 'running'],
    ['FAILED', 'failing'],
    ['CANCELED', null],
    ['SKIPPED', null],
    ['MANUAL', null],
  ])('reads a %s pipeline as %s checks', async (status, expected) => {
    installGlabShim(
      authStatus([{ host: HOST, state: 'success' }]),
      answerOf([mergeRequest(1, { headPipeline: { status } })]),
    );

    const [result] = await readPullRequestsByRef([ref('group/web', 1)]);

    expect(result?.pullRequest?.checks).toBe(expected);
  });

  it('reads a merge request from a fork as cross-repository, owned by the fork namespace', async () => {
    installGlabShim(
      authStatus([{ host: HOST, state: 'success' }]),
      answerOf([
        mergeRequest(1, { sourceProject: { fullPath: 'me/web-fork' } }),
      ]),
    );

    const [result] = await readPullRequestsByRef([ref('group/web', 1)]);

    expect(result?.pullRequest).toMatchObject({
      isCrossRepository: true,
      headRepositoryOwner: 'me',
    });
  });

  it('stops asking a server after two empty answers in a row and still returns every ref', async () => {
    installGlabShim(authStatus([{ host: HOST, state: 'success' }]), '');
    const refs = Array.from({ length: 40 }, (_, at) =>
      ref('group/web', at + 1),
    );

    const results = await readPullRequestsByRef(refs);

    expect(glabCalls().filter((call) => call.startsWith('api '))).toHaveLength(
      2,
    );
    expect(results).toEqual(
      refs.map((asked) => ({
        ref: asked,
        pullRequest: null,
        unread: 'failed',
      })),
    );
  });

  it('reads another project though a large one never answers', async () => {
    const api = join(binDir, 'api.json');
    installGlabShim(
      authStatus([{ host: HOST, state: 'success' }]),
      answerOf([mergeRequest(1)]),
    );
    writeFileSync(
      join(binDir, 'glab'),
      `#!/bin/sh
printf '%s\\n' "$*" >> "${argsLog}"
[ "$1" = "auth" ] && { cat "${join(binDir, 'auth.json')}"; exit; }
case "$*" in *=group/large*) exit 1 ;; esac
cat "${api}"
`,
    );

    const results = await readPullRequestsByRef([
      ...Array.from({ length: 40 }, (_, at) => ref('group/large', at + 1)),
      ref('group/web', 1),
    ]);

    expect(results.at(-1)?.pullRequest?.state).toBe('open');
    expect(results[0]).toMatchObject({ pullRequest: null, unread: 'failed' });
    expect(
      glabCalls().filter((call) => call.includes('=group/large')).length,
    ).toBeLessThan(5);
  });

  it('drops a merge request whose URL is not https', async () => {
    installGlabShim(
      authStatus([{ host: HOST, state: 'success' }]),
      answerOf([mergeRequest(1, { webUrl: 'javascript:alert(1)' })]),
    );

    const [result] = await readPullRequestsByRef([ref('group/web', 1)]);

    expect(result?.pullRequest).toBeNull();
  });
});
