import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { runGit } from './__tests__/git-changes-repo';
import { readProjectCode } from './project-code';

vi.setConfig({ testTimeout: 30_000 });

let dir = '';

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'geniro-project-'));
});

function repository(remote?: string, name = 'origin'): void {
  runGit(dir, ['init', '-q']);
  if (remote !== undefined) {
    runGit(dir, ['remote', 'add', name, remote]);
  }
}

describe('where a project keeps its code', () => {
  it.each([
    ['https://github.com/acme/web.git', 'github.com', 'acme/web'],
    ['git@github.com:acme/web.git', 'github.com', 'acme/web'],
    ['ssh://git@ssh.github.com:443/acme/web.git', 'github.com', 'acme/web'],
    ['git@GitLab.acme.example:team/api.git', 'gitlab.acme.example', null],
    ['https://git.acme.example:8443/team/api', 'git.acme.example:8443', null],
  ])('reads the server of %s', async (address, host, name) => {
    repository(address);
    expect(await readProjectCode(dir)).toEqual({
      place: 'host',
      host,
      repository: name,
      ownLogin: false,
    });
  });

  it('reads the one remote of a repository that has no origin', async () => {
    repository('https://github.com/acme/web.git', 'upstream');
    expect(await readProjectCode(dir)).toMatchObject({ host: 'github.com' });
  });

  it('names no host a CLI could read as an option', async () => {
    repository('ssh://git@-oProxyCommand=x/team/api.git');
    expect(await readProjectCode(dir)).toEqual({
      place: 'host',
      host: null,
      repository: null,
      ownLogin: false,
    });
  });

  it('says that the remote’s address holds a password, and keeps it to itself', async () => {
    repository('https://me:hunter2@github.com/acme/web.git');
    const code = await readProjectCode(dir);
    expect(code).toMatchObject({ host: 'github.com', ownLogin: true });
    expect(JSON.stringify(code)).not.toContain('hunter2');
  });

  it('names the repository git pushes to, and none where it pushes to several', async () => {
    repository('https://github.com/upstream/web.git');
    const pushTo = (...more: string[]): string =>
      runGit(dir, ['remote', 'set-url', '--push', ...more]);
    pushTo('origin', 'https://github.com/acme/web.git');
    expect(await readProjectCode(dir)).toMatchObject({
      repository: 'acme/web',
    });
    pushTo('--add', 'origin', 'https://github.com/mirror/web.git');
    expect(await readProjectCode(dir)).toMatchObject({
      host: 'github.com',
      repository: null,
    });
    pushTo('--add', 'origin', 'git@gitlab.com:acme/web.git');
    expect(await readProjectCode(dir)).toMatchObject({ host: null });
    runGit(dir, ['remote', 'add', 'mine', 'https://github.com/sam/web.git']);
    runGit(dir, ['config', 'remote.pushDefault', 'mine']);
    expect(await readProjectCode(dir)).toMatchObject({
      repository: 'sam/web',
    });
  });

  it('goes by the push remote of a branch only where work goes on there, since a new copy gets a branch of its own', async () => {
    repository('https://github.com/acme/web.git');
    runGit(dir, ['checkout', '-q', '-b', 'fix/one']);
    runGit(dir, [
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'one',
    ]);
    runGit(dir, ['remote', 'add', 'mine', 'https://github.com/sam/web.git']);
    runGit(dir, ['remote', 'add', 'fork', 'https://github.com/kim/web.git']);
    runGit(dir, ['config', 'remote.pushDefault', 'mine']);
    const pushesTo = (remote: string): string =>
      runGit(dir, ['config', 'branch.fix/one.pushRemote', remote]);
    pushesTo('fork');
    expect(await readProjectCode(dir, true)).toMatchObject({
      repository: 'kim/web',
    });
    // `gh pr checkout` writes an address there.
    pushesTo('https://github.com/lee/web.git');
    expect(await readProjectCode(dir, true)).toMatchObject({
      repository: 'lee/web',
    });
    expect(await readProjectCode(dir)).toMatchObject({
      repository: 'sam/web',
    });
    runGit(dir, ['checkout', '-q', '--detach']);
    expect(await readProjectCode(dir, true)).toMatchObject({
      repository: 'sam/web',
    });
  });

  it('tells a repository without a server, a plain folder and a folder that is gone apart', async () => {
    expect(await readProjectCode(dir)).toEqual({ place: 'no-repository' });
    repository();
    expect(await readProjectCode(dir)).toEqual({ place: 'local' });
    runGit(dir, ['remote', 'add', 'origin', '/srv/git/web.git']);
    expect(await readProjectCode(dir)).toEqual({ place: 'local' });
    expect(await readProjectCode(join(dir, 'gone'))).toEqual({
      place: 'unread',
    });
  });
});
