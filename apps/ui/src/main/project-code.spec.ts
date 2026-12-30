import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { runGit } from './__tests__/git-changes-repo';
import { readProjectCode } from './project-code';

const bin = vi.hoisted(() => ({ dir: '', missing: new Set<string>() }));

vi.mock('./resolve-binary', () => ({
  resolveBinary: (name: string) =>
    bin.missing.has(name) ? null : `${bin.dir}/${name}`,
}));

vi.setConfig({ testTimeout: 30_000 });

const GH_SIGNED_OUT =
  'To get started with GitHub CLI, please run:  gh auth login';

function shim(
  cli: 'gh' | 'glab',
  {
    stdout = '',
    stderr = '',
    code = 0,
  }: Partial<Record<'stdout' | 'stderr', string>> & { code?: number },
): void {
  writeFileSync(join(bin.dir, `${cli}.out`), stdout);
  writeFileSync(join(bin.dir, `${cli}.err`), stderr);
  writeFileSync(
    join(bin.dir, cli),
    `#!/bin/sh
printf '%s\\n' "${cli} $*" >> "${bin.dir}/calls"
cat "${bin.dir}/${cli}.out"
cat "${bin.dir}/${cli}.err" >&2
exit ${code}
`,
    { mode: 0o755 },
  );
}

const calls = (): string => readFileSync(join(bin.dir, 'calls'), 'utf8');

function glabHost(host: string, state: string, error = ''): void {
  shim('glab', {
    stdout: JSON.stringify({ hosts: [{ host, state, error }] }),
    code: state === 'success' ? 0 : 1,
  });
}

const glabKnowsNothingOf = (host: string): void =>
  shim('glab', {
    stdout: JSON.stringify({
      error: {
        message: `x ${host} has not been authenticated with glab; run \`glab auth login --hostname ${host}\` to authenticate`,
      },
    }),
    code: 1,
  });

let dir = '';

beforeEach(() => {
  bin.dir = mkdtempSync(join(tmpdir(), 'geniro-bin-'));
  bin.missing = new Set();
  writeFileSync(join(bin.dir, 'calls'), '');
  shim('gh', { stdout: '1' });
  glabKnowsNothingOf('any');
  dir = mkdtempSync(join(tmpdir(), 'geniro-project-'));
});

function repository(remote?: string, name = 'origin'): void {
  runGit(dir, ['init', '-q']);
  if (remote !== undefined) {
    runGit(dir, ['remote', 'add', name, remote]);
  }
}

const codeOf = (): Promise<unknown> => readProjectCode(dir);

describe('where a project keeps its code', () => {
  it.each([
    'https://github.com/acme/web.git',
    'git@github.com:acme/web.git',
    'ssh://git@ssh.github.com:443/acme/web.git',
  ])('reads %s as GitHub, signed in', async (address) => {
    repository(address);
    expect(await codeOf()).toEqual({
      place: 'host',
      host: 'github.com',
      forge: 'github',
      signIn: 'signed-in',
    });
  });

  it('reads the one remote of a repository that has no origin', async () => {
    repository('https://github.com/acme/web.git', 'upstream');
    expect(await codeOf()).toMatchObject({ host: 'github.com' });
  });

  it.each([
    ['no login', GH_SIGNED_OUT],
    ['a login GitHub no longer takes', 'gh: Bad credentials (HTTP 401)'],
  ])('says signed out, with the fix, for %s', async (_case, stderr) => {
    repository('https://github.com/acme/web.git');
    shim('gh', { stderr, code: 1 });
    expect(await codeOf()).toMatchObject({
      forge: 'github',
      signIn: { reason: 'signed-out', command: ['gh', 'auth', 'login'] },
    });
  });

  it('calls neither signed in nor signed out what the network did not answer', async () => {
    repository('https://github.com/acme/web.git');
    shim('gh', { stderr: 'error connecting to api.github.com', code: 1 });
    expect(await codeOf()).toMatchObject({ signIn: 'unread' });

    runGit(dir, ['remote', 'set-url', 'origin', 'https://gitlab.com/a/b.git']);
    glabHost(
      'gitlab.com',
      'error',
      'Get "https://gitlab.com/api/v4/user": dial tcp: connection refused',
    );
    expect(await codeOf()).toMatchObject({ forge: 'gitlab', signIn: 'unread' });
  });

  it('offers to install a CLI that is not on the Mac', async () => {
    repository('https://github.com/acme/web.git');
    bin.missing.add('gh');
    expect(await codeOf()).toMatchObject({
      signIn: { reason: 'cli-missing', command: ['brew', 'install', 'gh'] },
    });
  });

  it('knows a company’s own server as GitLab once glab is signed in to it', async () => {
    repository('git@code.acme.example:team/api.git');
    glabHost('code.acme.example', 'success');
    expect(await codeOf()).toEqual({
      place: 'host',
      host: 'code.acme.example',
      forge: 'gitlab',
      signIn: 'signed-in',
    });
  });

  it('says signed out for a refused GitLab login and for a server that names itself GitLab', async () => {
    repository('git@gitlab.com:team/api.git');
    glabHost('gitlab.com', 'error', '401 {message: 401 Unauthorized}');
    expect(await codeOf()).toMatchObject({
      signIn: { reason: 'signed-out', cli: 'glab' },
    });

    runGit(dir, ['remote', 'set-url', 'origin', 'git@gitlab.acme.example:t/a']);
    glabKnowsNothingOf('gitlab.acme.example');
    expect(await codeOf()).toMatchObject({
      forge: 'gitlab',
      signIn: {
        reason: 'signed-out',
        command: ['glab', 'auth', 'login', '--hostname', 'gitlab.acme.example'],
      },
    });
  });

  it.each([
    ['nobody is signed in to', false],
    ['nothing here could ask', true],
  ])(
    'claims no sign-in and offers no fix for an unknown host %s',
    async (_case, missing) => {
      repository('https://git.acme.example/team/api.git');
      if (missing) {
        bin.missing.add('glab');
      }
      expect(await codeOf()).toEqual({
        place: 'host',
        host: 'git.acme.example',
        forge: null,
        signIn: 'unread',
      });
    },
  );

  it('never hands a CLI a host it could read as an option, nor asks gh about any host but github.com', async () => {
    repository('ssh://git@-oProxyCommand=x/team/api.git');
    expect(await codeOf()).toMatchObject({ host: null, signIn: 'unread' });
    expect(calls()).toBe('');

    runGit(dir, [
      'remote',
      'set-url',
      'origin',
      'https://github.acme.example/a/b',
    ]);
    await codeOf();
    expect(calls()).not.toContain('gh api');
  });

  it('keeps a password in the remote’s address to itself', async () => {
    repository('https://me:hunter2@github.com/acme/web.git');
    expect(JSON.stringify(await readProjectCode(dir))).not.toContain('hunter2');
    expect(calls()).not.toContain('hunter2');
  });

  it('tells a repository without a server, a plain folder and a folder that is gone apart', async () => {
    expect(await codeOf()).toEqual({ place: 'no-repository' });
    repository();
    expect(await codeOf()).toEqual({ place: 'local' });
    runGit(dir, ['remote', 'add', 'origin', '/srv/git/web.git']);
    expect(await codeOf()).toEqual({ place: 'local' });
    dir = join(dir, 'gone');
    expect(await codeOf()).toEqual({ place: 'unread' });
    expect(calls()).toBe('');
  });
});
