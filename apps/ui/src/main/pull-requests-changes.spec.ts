import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { PullRequestRef } from '../shared/contracts';
import type * as ResolveBinary from './resolve-binary';

const binary = vi.hoisted(() => ({ missing: [] as string[] }));

vi.mock('./resolve-binary', async (importOriginal) => {
  const actual = await importOriginal<typeof ResolveBinary>();
  return {
    ...actual,
    resolveBinary: (name: string, override?: string) =>
      binary.missing.includes(name)
        ? null
        : actual.resolveBinary(name, override),
  };
});

import { readPullRequestChanges } from './pull-requests';

vi.setConfig({ testTimeout: 30_000 });

const HOST = 'gitlab.example.com';

let binDir = '';
let argsLog = '';
let originalPath = '';

function installShim(cli: 'gh' | 'glab', body?: string): void {
  writeFileSync(
    join(binDir, cli),
    `#!/bin/sh
printf '%s\\n' "$*" >> "${argsLog}"
if [ "$1" = "auth" ]; then cat "${join(binDir, 'auth.json')}"; exit 1; fi
${
  body ??
  `for last; do :; done
page="\${last##*&page=}"
file="${binDir}/page$page.json"
if [ -f "$file" ]; then cat "$file"; else echo '[]'; fi`
}
`,
    { mode: 0o755 },
  );
  process.env.PATH = `${binDir}:${originalPath}`;
}

function page(number: number, rows: readonly unknown[]): void {
  writeFileSync(join(binDir, `page${number}.json`), JSON.stringify(rows));
}

function signedIn(...hosts: string[]): void {
  writeFileSync(
    join(binDir, 'auth.json'),
    JSON.stringify({
      hosts: hosts.map((host) => ({ host, state: 'success', subfolder: '' })),
    }),
  );
}

const calls = (): string[] =>
  readFileSync(argsLog, 'utf8').trim().split('\n').filter(Boolean);

const apiCalls = (): string[] =>
  calls().filter((call) => call.startsWith('api '));

const github = (
  number: number,
  owner = 'acme',
  repo = 'web',
): PullRequestRef => ({
  owner,
  repo,
  number,
  url: `https://github.com/${owner}/${repo}/pull/${number}`,
});

function gitlab(number: number, path = 'group/sub/web'): PullRequestRef {
  const cut = path.lastIndexOf('/');
  return {
    owner: path.slice(0, cut),
    repo: path.slice(cut + 1),
    number,
    url: `https://${HOST}/${path}/-/merge_requests/${number}`,
    kind: 'gitlab',
    host: HOST,
    path,
  };
}

const PATCH = '@@ -1,2 +1,2 @@\n-const a = 1;\n+const a = 2;\n const b = 3;';

const ghFile = (
  filename: string,
  over: Record<string, unknown> = {},
): Record<string, unknown> => ({
  filename,
  status: 'modified',
  additions: 1,
  deletions: 1,
  patch: PATCH,
  ...over,
});

const glFile = (
  path: string,
  over: Record<string, unknown> = {},
): Record<string, unknown> => ({
  old_path: path,
  new_path: path,
  new_file: false,
  renamed_file: false,
  deleted_file: false,
  too_large: false,
  collapsed: false,
  diff: PATCH + '\n',
  ...over,
});

const hundred = (prefix: string): unknown[] =>
  Array.from({ length: 100 }, (_, at) =>
    ghFile(`${prefix}/${String(at).padStart(3, '0')}.ts`),
  );

beforeEach(() => {
  binDir = mkdtempSync(join(tmpdir(), 'geniro-pr-files-'));
  argsLog = join(binDir, 'args.log');
  writeFileSync(argsLog, '');
  originalPath = process.env.PATH ?? '';
  binary.missing = [];
});

afterEach(() => {
  process.env.PATH = originalPath;
  rmSync(binDir, { recursive: true, force: true });
});

describe('readPullRequestChanges for GitHub', () => {
  it('reads each file with its status, figures and patch, sorted by path', async () => {
    page(1, [
      ghFile('src/z.ts', { status: 'added', additions: 3, deletions: 0 }),
      ghFile('src/gone.ts', { status: 'removed', additions: 0, deletions: 2 }),
      ghFile('src/a.ts', { status: 'changed' }),
    ]);
    installShim('gh');

    const [result] = await readPullRequestChanges([github(7)]);

    expect(result?.ref).toEqual(github(7));
    expect(result?.unavailableReason).toBeNull();
    expect(result?.truncated).toBe(false);
    expect(result?.changes.map((c) => [c.path, c.status])).toEqual([
      ['src/a.ts', 'modified'],
      ['src/gone.ts', 'deleted'],
      ['src/z.ts', 'added'],
    ]);
    expect(result?.changes[2]).toMatchObject({
      added: 3,
      removed: 0,
      oldPath: null,
      diff: PATCH,
    });
    expect(apiCalls()).toEqual([
      'api repos/acme/web/pulls/7/files?per_page=100&page=1',
    ]);
  });

  it('keeps a renamed file’s old path, and calls a rename with no changes a file with none', async () => {
    page(1, [
      ghFile('src/new.ts', {
        status: 'renamed',
        previous_filename: 'src/old.ts',
        additions: 0,
        deletions: 0,
        patch: undefined,
      }),
    ]);
    installShim('gh');

    const [result] = await readPullRequestChanges([github(7)]);

    expect(result?.changes[0]).toEqual({
      path: 'src/new.ts',
      status: 'renamed',
      oldPath: 'src/old.ts',
      diff: '',
      added: 0,
      removed: 0,
    });
  });

  it('gives a file the host sends no patch for no diff, and the figures as given', async () => {
    page(1, [
      ghFile('img/logo.png', { additions: 0, deletions: 0, patch: undefined }),
      ghFile('dist/bundle.js', {
        additions: 900,
        deletions: 4,
        patch: undefined,
      }),
    ]);
    installShim('gh');

    const [result] = await readPullRequestChanges([github(7)]);

    expect(
      result?.changes.map((c) => [c.path, c.diff, c.added, c.removed]),
    ).toEqual([
      ['dist/bundle.js', null, 900, 4],
      ['img/logo.png', null, 0, 0],
    ]);
  });

  it('cuts a very long patch and says so, as the folder’s own diff does', async () => {
    const long = ['@@ -0,0 +1,3000 @@', ...Array(3000).fill('+x')].join('\n');
    page(1, [ghFile('big.ts', { additions: 3000, deletions: 0, patch: long })]);
    installShim('gh');

    const [result] = await readPullRequestChanges([github(7)]);

    expect(result?.changes[0]?.added).toBe(3000);
    expect(result?.changes[0]?.diff?.split('\n').at(-1)).toMatch(
      /^… 1001 more lines/u,
    );
  });

  it('asks for further pages until one comes back short', async () => {
    page(1, hundred('a'));
    page(2, [ghFile('b/last.ts')]);
    installShim('gh');

    const [result] = await readPullRequestChanges([github(7)]);

    expect(result?.changes).toHaveLength(101);
    expect(result?.truncated).toBe(false);
    expect(apiCalls()).toHaveLength(2);
    expect(apiCalls()[1]).toContain('&page=2');
  });

  it('keeps at most 500 files and says the list was cut', async () => {
    for (let number = 1; number <= 6; number += 1) {
      page(number, hundred(`p${number}`));
    }
    installShim('gh');

    const [result] = await readPullRequestChanges([github(7)]);

    expect(result?.changes).toHaveLength(500);
    expect(result?.truncated).toBe(true);
    expect(apiCalls()).toHaveLength(6);
  });

  it('calls exactly 500 files the whole list', async () => {
    for (let number = 1; number <= 5; number += 1) {
      page(number, hundred(`p${number}`));
    }
    installShim('gh');

    const [result] = await readPullRequestChanges([github(7)]);

    expect(result?.changes).toHaveLength(500);
    expect(result?.truncated).toBe(false);
  });

  it('keeps what it read when a later page fails, and says why', async () => {
    installShim(
      'gh',
      `case "$*" in
  *"&page=1") cat "${join(binDir, 'page1.json')}" ;;
  *) echo '{"message":"Server Error"}'; exit 1 ;;
esac`,
    );
    page(1, hundred('a'));

    const [result] = await readPullRequestChanges([github(7)]);

    expect(result?.changes).toHaveLength(100);
    expect(result?.truncated).toBe(true);
    expect(result?.unavailableReason).toContain('Server Error');
  });

  it('answers one entry per pull request, in order', async () => {
    page(1, [ghFile('a.ts')]);
    installShim('gh');

    const results = await readPullRequestChanges([
      github(2, 'acme', 'api'),
      github(1),
    ]);

    expect(results.map((r) => r.ref)).toEqual([
      github(2, 'acme', 'api'),
      github(1),
    ]);
    expect(results.every((r) => r.changes.length === 1)).toBe(true);
  });

  it('keeps the answers in order when the first of several read at once comes back last', async () => {
    installShim(
      'gh',
      `for last; do :; done
number="\${last#*/pulls/}"; number="\${number%%/*}"
if [ "$number" = "2" ]; then sleep 0.3; fi
echo "[{\\"filename\\":\\"f$number.ts\\",\\"status\\":\\"added\\",\\"additions\\":1,\\"deletions\\":0}]"`,
    );

    const results = await readPullRequestChanges(
      [1, 2, 3, 4, 5, 6, 7].map((number) => github(number)),
    );

    expect(results.map((result) => result.changes[0]?.path)).toEqual(
      [1, 2, 3, 4, 5, 6, 7].map((number) => `f${number}.ts`),
    );
  });

  it('says how to install gh when it is not on the machine', async () => {
    binary.missing = ['gh'];

    const [result] = await readPullRequestChanges([github(7)]);

    expect(result?.changes).toEqual([]);
    expect(result?.unavailableReason).toBeTruthy();
    expect(result?.access).toEqual({
      reason: 'cli-missing',
      cli: 'gh',
      host: 'github.com',
      command: ['brew', 'install', 'gh'],
    });
  });

  it('says gh is signed out, and asks no further pull request', async () => {
    installShim(
      'gh',
      `echo "To get started with GitHub CLI, please run:  gh auth login" >&2; exit 4`,
    );

    const results = await readPullRequestChanges([github(7), github(8)]);

    expect(results.map((r) => r.access?.reason)).toEqual([
      'signed-out',
      'signed-out',
    ]);
    expect(results.every((r) => r.unavailableReason !== null)).toBe(true);
    expect(apiCalls()).toHaveLength(1);
  });

  it('says the login has no access when GitHub answers Not Found', async () => {
    installShim(
      'gh',
      `echo '{"message":"Not Found","status":"404"}'; echo "gh: Not Found (HTTP 404)" >&2; exit 1`,
    );

    const [result] = await readPullRequestChanges([github(7)]);

    expect(result?.access).toEqual({
      reason: 'no-access',
      cli: 'gh',
      host: 'github.com',
      path: 'acme/web',
      command: null,
    });
  });

  it('says why in words when the query fails for another reason', async () => {
    installShim('gh', `echo '{"message":"API rate limit exceeded"}'; exit 1`);

    const [result] = await readPullRequestChanges([github(7)]);

    expect(result?.access).toBeUndefined();
    expect(result?.changes).toEqual([]);
    expect(result?.unavailableReason).toContain('API rate limit exceeded');
  });

  it('says so when gh prints nothing at all', async () => {
    installShim('gh', 'exit 1');

    const [result] = await readPullRequestChanges([github(7)]);

    expect(result?.unavailableReason).toBeTruthy();
    expect(result?.changes).toEqual([]);
  });

  it('encodes an agent-written path so it stays one argument inside the path', async () => {
    page(1, [ghFile('a.ts')]);
    installShim('gh');

    await readPullRequestChanges([
      { owner: 'a b;$(false)', repo: 'r?x=1#y{z}', number: 3, url: '' },
    ]);

    expect(apiCalls()).toEqual([
      'api repos/a%20b%3B%24(false)/r%3Fx%3D1%23y%7Bz%7D/pulls/3/files?per_page=100&page=1',
    ]);
  });

  it('asks nothing about a path segment that would climb out, or a number that is none', async () => {
    installShim('gh');

    const results = await readPullRequestChanges([
      { owner: '..', repo: 'web', number: 3, url: '' },
      { owner: 'acme', repo: '.', number: 3, url: '' },
      github(0),
    ]);

    expect(calls()).toEqual([]);
    expect(results.every((r) => r.unavailableReason !== null)).toBe(true);
  });
});

describe('readPullRequestChanges for GitLab', () => {
  it('reads a merge request’s diffs through glab, with the project path encoded', async () => {
    signedIn(HOST);
    page(1, [
      glFile('src/a.ts'),
      glFile('src/new.ts', {
        old_path: 'src/old.ts',
        renamed_file: true,
        diff: '',
      }),
      glFile('src/add.ts', { new_file: true, diff: '@@ -0,0 +1 @@\n+x\n' }),
      glFile('src/del.ts', { deleted_file: true, diff: '@@ -1 +0,0 @@\n-x\n' }),
      glFile('src/huge.ts', { too_large: true, diff: '' }),
    ]);
    installShim('glab');

    const [result] = await readPullRequestChanges([gitlab(42)]);

    expect(apiCalls()).toEqual([
      `api --hostname ${HOST} projects/group%2Fsub%2Fweb/merge_requests/42/diffs?per_page=100&page=1`,
    ]);
    expect(
      result?.changes.map((c) => [c.path, c.status, c.added, c.removed]),
    ).toEqual([
      ['src/a.ts', 'modified', 1, 1],
      ['src/add.ts', 'added', 1, 0],
      ['src/del.ts', 'deleted', 0, 1],
      ['src/huge.ts', 'modified', null, null],
      ['src/new.ts', 'renamed', 0, 0],
    ]);
    const byPath = new Map(result?.changes.map((c) => [c.path, c]));
    expect(byPath.get('src/new.ts')?.oldPath).toBe('src/old.ts');
    expect(byPath.get('src/new.ts')?.diff).toBe('');
    expect(byPath.get('src/huge.ts')?.diff).toBeNull();
    expect(byPath.get('src/a.ts')?.diff).toContain('+const a = 2;');
  });

  it('pages a long merge request the same way', async () => {
    signedIn(HOST);
    page(
      1,
      Array.from({ length: 100 }, (_, at) => glFile(`f/${at}.ts`)),
    );
    page(2, [glFile('g.ts')]);
    installShim('glab');

    const [result] = await readPullRequestChanges([gitlab(42)]);

    expect(result?.changes).toHaveLength(101);
    expect(apiCalls()).toHaveLength(2);
  });

  it('asks a host glab is not signed in to nothing, and checks the login once', async () => {
    signedIn('other.example.com');
    installShim('glab');

    const results = await readPullRequestChanges([gitlab(1), gitlab(2)]);

    expect(apiCalls()).toEqual([]);
    expect(calls().filter((c) => c.startsWith('auth '))).toHaveLength(1);
    expect(results[0]?.access).toEqual({
      reason: 'signed-out',
      cli: 'glab',
      host: HOST,
      command: ['glab', 'auth', 'login', '--hostname', HOST],
    });
    expect(results[1]?.access?.reason).toBe('signed-out');
  });

  it('says glab needs installing, or updating', async () => {
    binary.missing = ['glab'];
    const [missing] = await readPullRequestChanges([gitlab(1)]);
    expect(missing?.access?.reason).toBe('cli-missing');

    binary.missing = [];
    writeFileSync(join(binDir, 'auth.json'), 'unknown flag: --output');
    installShim('glab');
    const [old] = await readPullRequestChanges([gitlab(1)]);
    expect(old?.access?.reason).toBe('outdated-cli');
  });

  it('says the login has no access when GitLab answers 404', async () => {
    signedIn(HOST);
    installShim('glab', `echo '{"message":"404 Project Not Found"}'; exit 1`);

    const [result] = await readPullRequestChanges([gitlab(42)]);

    expect(result?.access).toEqual({
      reason: 'no-access',
      cli: 'glab',
      host: HOST,
      path: 'group/sub/web',
      command: null,
    });
  });
});
