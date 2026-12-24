import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fakeSpawn } from '../../../__tests__/fake-child';
import type {
  HookSettingsFile,
  ScriptPermissionRules,
} from '../../adapter.types';
import { ClaudeAdapter } from '../claude.adapter';
import { toolHooksOf } from './claude-tool-hooks.utils';

const PROJECT = '.claude/settings.json';
const LOCAL = '.claude/settings.local.json';

let root: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'claude-main-local-'));
  mkdirSync(join(root, 'home'));
  linkWorktree('repo/.git', 'tree');
  mkdirSync(join(root, 'repo/sub'));
  mkdirSync(join(root, 'tree/sub'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

/** The files `git worktree add` leaves behind for `tree`, cut from the repository whose git folder is `gitFolder`. */
function linkWorktree(gitFolder: string, tree: string): void {
  const entry = join(root, gitFolder, 'worktrees', tree);
  mkdirSync(entry, { recursive: true });
  mkdirSync(join(root, tree), { recursive: true });
  writeFileSync(join(entry, 'commondir'), '../..\n');
  writeFileSync(join(entry, 'gitdir'), `${join(root, tree, '.git')}\n`);
  writeFileSync(join(root, tree, '.git'), `gitdir: ${entry}\n`);
}

function put(file: string, value: unknown): void {
  const path = join(root, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    typeof value === 'string' ? value : JSON.stringify(value),
  );
}

const hooksRunning = (command: string, timeout?: number) => ({
  PreToolUse: [{ hooks: [{ type: 'command', command, timeout }] }],
});

const adapter = (): ClaudeAdapter =>
  new ClaudeAdapter({ homeDir: join(root, 'home') });

const placeOf = (cwd: string) => ({
  cwd: join(root, cwd),
  configDir: null,
  loadedHooks: { settings: [], plugins: [] },
});

async function rulesIn(cwd: string): Promise<ScriptPermissionRules> {
  const reading = await adapter().readScriptPermissionRules(placeOf(cwd));
  if (!('rules' in reading)) {
    throw new Error('claude keeps permission rules');
  }
  return reading.rules;
}

async function hooksIn(cwd: string): Promise<string[]> {
  const hooks = await adapter().readScriptHooks(placeOf(cwd), 'command');
  return hooks.map((hook) => hook.command);
}

// Each case is what claude 2.1.354 itself did with the same files.
describe("the main checkout's settings.local.json", () => {
  it.each(['tree', 'tree/sub', 'repo/sub'])(
    'guards the calls of a script in %s',
    async (cwd) => {
      put(`repo/${LOCAL}`, {
        hooks: hooksRunning('guard.sh'),
        permissions: { deny: ['Bash(rm:*)'], ask: ['Bash(git push:*)'] },
      });

      expect(await rulesIn(cwd)).toEqual({
        allow: [],
        ask: [{ kind: 'command', match: 'prefix', command: 'git push' }],
        deny: [{ kind: 'command', match: 'prefix', command: 'rm' }],
      });
      expect(await hooksIn(cwd)).toEqual(['guard.sh']);
    },
  );

  it('guards a read by the hooks that match Read', async () => {
    put(`repo/${LOCAL}`, {
      hooks: {
        PreToolUse: [
          {
            matcher: 'Read',
            hooks: [{ type: 'command', command: 'secrets.sh' }],
          },
          {
            matcher: 'Grep|Glob',
            hooks: [{ type: 'command', command: 'search.sh' }],
          },
        ],
      },
    });

    const hooks = await adapter().readScriptHooks(placeOf('tree'), 'read');
    expect(hooks.map(({ command, toolName }) => [command, toolName])).toEqual([
      ['secrets.sh', 'Read'],
    ]);
  });

  it('reads its paths against the folder of the chat, as claude does', async () => {
    put(`repo/${LOCAL}`, {
      permissions: { deny: ['Edit(/generated/**)', 'Read(secrets/**)'] },
    });

    expect((await rulesIn('tree')).deny).toEqual([
      { kind: 'edit', base: join(root, 'tree'), pattern: '/generated/**' },
      { kind: 'read', base: join(root, 'tree'), pattern: 'secrets/**' },
    ]);
  });

  it('allows a script nothing, while the own file of the folder still does', async () => {
    put(`repo/${LOCAL}`, { permissions: { allow: ['Bash(curl:*)'] } });
    put(`tree/${LOCAL}`, { permissions: { allow: ['Bash(ls:*)'] } });

    expect((await rulesIn('tree')).allow).toEqual([
      { kind: 'command', match: 'prefix', command: 'ls' },
    ]);
  });

  it('is read once, allow rules included, in the main checkout itself', async () => {
    put(`repo/${LOCAL}`, {
      permissions: { allow: ['Bash(ls:*)'], deny: ['Bash(rm:*)'] },
    });
    symlinkSync(join(root, 'repo'), join(root, 'link'));

    for (const cwd of ['repo', 'link']) {
      expect(await rulesIn(cwd)).toEqual({
        allow: [{ kind: 'command', match: 'prefix', command: 'ls' }],
        ask: [],
        deny: [{ kind: 'command', match: 'prefix', command: 'rm' }],
      });
    }
  });

  it('refuses the call when it cannot be parsed', async () => {
    put(`repo/${LOCAL}`, '{ "permissions": ');

    await expect(rulesIn('tree')).rejects.toThrow(
      /repo.*settings\.local\.json/,
    );
    await expect(hooksIn('tree')).rejects.toThrow(
      /repo.*settings\.local\.json/,
    );
  });

  it('leaves the shared settings.json of the main checkout to its own folder', async () => {
    put(`repo/${PROJECT}`, {
      hooks: hooksRunning('guard.sh'),
      permissions: { deny: ['Bash(rm:*)'] },
    });

    expect((await rulesIn('tree')).deny).toEqual([]);
    expect(await hooksIn('tree')).toEqual([]);
  });

  it("guards a moved worktree's subfolder by the worktree's own root, not by the checkout it lost", async () => {
    put('moved/.git', `gitdir: ${join(root, 'repo/.git/worktrees/tree')}\n`);
    mkdirSync(join(root, 'moved/sub'));
    put(`moved/${LOCAL}`, { hooks: hooksRunning('own-root.sh') });
    put(`repo/${LOCAL}`, { hooks: hooksRunning('lost.sh') });

    expect(await hooksIn('moved/sub')).toEqual(['own-root.sh']);
  });

  it('follows a worktree linked by relative paths, from a link to its subfolder', async () => {
    writeFileSync(
      join(root, 'tree/.git'),
      'gitdir: ../repo/.git/worktrees/tree\n',
    );
    writeFileSync(
      join(root, 'repo/.git/worktrees/tree/gitdir'),
      '../../../../tree/.git\n',
    );
    symlinkSync(join(root, 'tree/sub'), join(root, 'link'));
    put(`repo/${LOCAL}`, { hooks: hooksRunning('guard.sh') });

    expect(await hooksIn('link')).toEqual(['guard.sh']);
  });

  it('is not read from a home folder that is a repository itself', async () => {
    mkdirSync(join(root, 'home/.git'));
    mkdirSync(join(root, 'home/work'));
    put(`home/${LOCAL}`, { hooks: hooksRunning('home.sh') });

    expect(await hooksIn('home/work')).toEqual([]);
  });

  it('runs a hook both local files name once, with the time limit of the main checkout', async () => {
    put(`tree/${LOCAL}`, { hooks: hooksRunning('guard.sh', 5) });
    put(`repo/${LOCAL}`, { hooks: hooksRunning('guard.sh', 7) });

    const hooks = await adapter().readScriptHooks(placeOf('tree'), 'command');
    expect(hooks.map(({ command, timeoutMs }) => [command, timeoutMs])).toEqual(
      [['guard.sh', 7_000]],
    );
  });
});

describe("the main checkout's settings.local.json, changed while a session runs", () => {
  const main = `repo/${LOCAL}`;

  /** What a claude started in the worktree now holds a script's call to, read again on every call. */
  function startedInWorktree(): () => Promise<string[]> {
    const { spawn, child } = fakeSpawn();
    const claude = new ClaudeAdapter({ spawn, homeDir: join(root, 'home') });
    const session = claude.startSession(
      { prompt: 'go', cwd: join(root, 'tree'), approvalMode: 'auto' },
      { runScoped: true },
    );
    child.stdout.emitData(
      `${JSON.stringify({ type: 'system', subtype: 'init', session_id: 's1', plugins: [] })}\n`,
    );
    return async () => {
      const place = { ...placeOf('tree'), loadedHooks: session.loadedHooks };
      const hooks = await claude.readScriptHooks(place, 'command');
      return hooks.map((hook) => hook.command);
    };
  }

  it.each<[string, unknown]>([
    ['emptied', {}],
    [
      'switched off',
      { hooks: hooksRunning('guard.sh'), disableAllHooks: true },
    ],
  ])('keeps its hook once it is %s', async (_name, value) => {
    put(main, { hooks: hooksRunning('guard.sh') });
    const hooksNow = startedInWorktree();
    put(main, value);

    expect(await hooksNow()).toEqual(['guard.sh']);
  });

  it('keeps the hooks it alone switched on for the session', async () => {
    put(`home/${PROJECT}`, {
      hooks: hooksRunning('user.sh'),
      disableAllHooks: true,
    });
    put(main, { disableAllHooks: false });
    const hooksNow = startedInWorktree();
    put(main, {});

    expect(await hooksNow()).toEqual(['user.sh']);
  });

  it('adds a hook written since', async () => {
    const hooksNow = startedInWorktree();
    put(main, { hooks: hooksRunning('late.sh') });

    expect(await hooksNow()).toEqual(['late.sh']);
  });
});

describe('disableAllHooks over the settings files of a worktree', () => {
  // user, project, own local, main local.
  it.each<[string, boolean]>([
    ['----', true],
    ['T---', false],
    ['TF--', false],
    ['-T--', false],
    ['--T-', false],
    ['TTF-', true],
    ['---T', true],
    ['--FT', true],
    ['T--T', false],
    ['--TT', false],
    ['TT-F', true],
    ['TTTF', true],
  ])('%s runs the hooks: %s', async (switches, run) => {
    const files = [
      `home/${PROJECT}`,
      `tree/${PROJECT}`,
      `tree/${LOCAL}`,
      `repo/${LOCAL}`,
    ];
    files.forEach((file, index) => {
      const value = { T: true, F: false }[switches[index]!];
      put(file, {
        hooks: hooksRunning(`${index}.sh`),
        disableAllHooks: value,
      });
    });

    const own = ['0.sh', '1.sh', '2.sh'];
    expect(await hooksIn('tree')).toEqual(
      run ? [...own, ...(switches.endsWith('T') ? [] : ['3.sh'])] : [],
    );
  });

  it("never switches off the administrator's hooks, which only their own file can", () => {
    const file = (
      command: string,
      disableAllHooks: boolean,
      managed: boolean,
    ): HookSettingsFile => ({
      path: `/${command}`,
      managed,
      settings: { hooks: hooksRunning(command), disableAllHooks },
    });
    const commands = (...files: HookSettingsFile[]): string[] =>
      toolHooksOf(files, [], 'Bash').map((hook) => hook.command);

    expect(
      commands(file('managed.sh', false, true), file('own.sh', true, false)),
    ).toEqual(['managed.sh']);
    expect(
      commands(file('managed.sh', true, true), file('own.sh', false, false)),
    ).toEqual([]);
  });
});
