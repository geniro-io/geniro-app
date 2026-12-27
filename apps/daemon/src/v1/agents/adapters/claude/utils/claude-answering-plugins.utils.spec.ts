import {
  chmodSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { fakeSpawn } from '../../../__tests__/fake-child';
import { tempDir } from '../../../__tests__/temp-dir';
import { spawnAnswering } from '../../__tests__/fake-group-child';
import type { AgentEvent, AgentTurnInput } from '../../adapter.types';
import { ClaudeAdapter } from '../claude.adapter';
import { answeringPluginsOn } from './claude-answering-plugins.utils';

const KEY = 'gitkraken-hooks@gitkraken';
const PROJECT = '.claude/settings.json';
const LOCAL = '.claude/settings.local.json';

let root: string;
let home: string;
let repo: string;

beforeEach(() => {
  root = tempDir('claude-answering-plugins-');
  home = join(root, 'home');
  repo = join(root, 'repo');
  const pointer = join(repo, '.git/worktrees/tree');
  mkdirSync(pointer, { recursive: true });
  mkdirSync(join(repo, 'sub'));
  mkdirSync(join(root, 'tree/sub'), { recursive: true });
  writeFileSync(join(root, 'tree/.git'), `gitdir: ${pointer}\n`);
  writeFileSync(join(pointer, 'gitdir'), `${join(root, 'tree/.git')}\n`);
});

function writeJson(file: string, value: unknown): void {
  const path = join(root, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
}

function switchPlugin(file: string, on: boolean, key = KEY): void {
  writeJson(file, { enabledPlugins: { [key]: on } });
}

/** What claude records of the plugin's marketplace, and of the plugin when it is installed from it. */
function recordPlugin(source: string | null, installed: boolean): void {
  writeJson('home/.claude/plugins/known_marketplaces.json', {
    other: { source: { source: 'directory' } },
    ...(source === null ? {} : { gitkraken: { source: { source } } }),
  });
  writeJson('home/.claude/plugins/installed_plugins.json', {
    plugins: installed ? { [KEY]: [{ scope: 'user' }] } : {},
  });
}

describe('answeringPluginsOn', () => {
  // Each row is what claude 2.1.354 itself loaded from the same files.
  it.each<[string, boolean, [string, boolean][], string, boolean]>([
    ['the user file alone', true, [], 'repo', true],
    ['project over user', false, [[`repo/${PROJECT}`, true]], 'repo', true],
    ['a project off', true, [[`repo/${PROJECT}`, false]], 'repo', false],
    [
      'local over project',
      true,
      [
        [`repo/${PROJECT}`, false],
        [`repo/${LOCAL}`, true],
      ],
      'repo',
      true,
    ],
    [
      'the main checkout’s local file over a worktree’s own',
      true,
      [
        [`repo/${LOCAL}`, false],
        [`tree/${LOCAL}`, true],
      ],
      'tree',
      false,
    ],
    [
      'a worktree’s own local file',
      false,
      [[`tree/${LOCAL}`, true]],
      'tree',
      true,
    ],
    [
      'the main checkout’s local file from a worktree’s folder',
      false,
      [[`repo/${LOCAL}`, true]],
      'tree/sub',
      true,
    ],
    [
      'no project file of a folder above',
      false,
      [[`repo/${PROJECT}`, true]],
      'repo/sub',
      false,
    ],
  ])('reads %s', (_name, user, files, cwd, on) => {
    switchPlugin('home/.claude/settings.json', user);
    for (const [file, value] of files) {
      switchPlugin(file, value);
    }
    expect(answeringPluginsOn(join(root, cwd), join(home, '.claude'))).toEqual(
      on ? [KEY] : [],
    );
  });

  it('names no plugin that is not on the list, and none for a file it cannot parse', () => {
    switchPlugin('home/.claude/settings.json', true, 'warp@claude-code-warp');
    writeFileSync(join(root, 'broken.json'), '{');
    expect(answeringPluginsOn(repo, join(home, '.claude'))).toEqual([]);
    writeFileSync(join(home, '.claude/settings.json'), '{');
    expect(answeringPluginsOn(repo, join(home, '.claude'))).toEqual([]);
  });
});

describe('ClaudeAdapter — a plugin that answers permission requests', () => {
  beforeEach(() => recordPlugin('directory', true));

  const settingsOf = (args: readonly string[]): Record<string, unknown> =>
    JSON.parse(args[args.indexOf('--settings') + 1]!) as Record<
      string,
      unknown
    >;
  const init = (sources?: string[]): string =>
    `${JSON.stringify({ type: 'system', subtype: 'init', session_id: 's1', plugins: sources?.map((source) => ({ source })) })}\n`;

  function startTurn(input: Partial<AgentTurnInput> = {}) {
    const { spawn, child, captured } = fakeSpawn();
    const events: AgentEvent[] = [];
    new ClaudeAdapter({ spawn, homeDir: home, waitForMcpServers: false }).start(
      { prompt: 'p', cwd: repo, approvalMode: 'ask', ...input },
      (event) => events.push(event),
    );
    return {
      settings: settingsOf(captured.args!),
      noticesAfter: (loaded?: string[]) => {
        child.stdout.emitData(init(loaded));
        return events.filter((event) => event.type === 'notice');
      },
    };
  }

  it('switches it off beside the other settings of the turn, and writes no file', () => {
    switchPlugin('home/.claude/settings.json', true);
    const file = join(home, '.claude/settings.json');
    const before = readFileSync(file, 'utf8');

    expect(startTurn({ replyLanguage: 'Russian' }).settings).toEqual({
      crossSessionInbound: 'refuse',
      language: 'Russian',
      enabledPlugins: { [KEY]: false },
    });
    expect(readFileSync(file, 'utf8')).toBe(before);
  });

  it('reads the config folder of the run, and says nothing while the plugin is off there', () => {
    switchPlugin('home/.claude/settings.json', true);
    const { settings, noticesAfter } = startTurn({
      configDir: join(root, 'other-profile'),
    });
    expect(settings).toEqual({ crossSessionInbound: 'refuse' });
    expect(noticesAfter([])).toEqual([]);
  });

  it('tells the thread what is off and what that costs', () => {
    switchPlugin('home/.claude/settings.json', true);
    expect(startTurn().noticesAfter(['other@market'])).toEqual([
      expect.objectContaining({
        severity: 'info',
        oncePerInstall: `answering-plugin-off:${KEY}`,
        message: expect.stringContaining(
          'GitKraken will not show these agents',
        ),
      }),
    ]);
  });

  it('switches it off in a hidden lessons turn too, without spending the one notice there', () => {
    switchPlugin('home/.claude/settings.json', true);
    const { settings, noticesAfter } = startTurn({ readOnly: true });
    expect(settings.enabledPlugins).toEqual({ [KEY]: false });
    expect(noticesAfter([])).toEqual([]);
  });

  // Each row is whether claude 2.1.354 itself loaded the plugin a shared project file switches on.
  it.each<[string, string | null, boolean, boolean]>([
    ['nothing of it in the profile', null, false, false],
    ['an install left of a marketplace that is gone', null, true, false],
    ['a remote marketplace alone', 'github', false, false],
    ['an install from a remote marketplace', 'github', true, true],
    ['a marketplace folder, read in place', 'directory', false, true],
  ])(
    'with %s, keeps the flag and is silent unless claude would have run it',
    (_name, source, installed, told) => {
      switchPlugin(`repo/${PROJECT}`, true);
      recordPlugin(source, installed);
      const { settings, noticesAfter } = startTurn();
      expect(settings.enabledPlugins).toEqual({ [KEY]: false });
      expect(noticesAfter([])).toHaveLength(told ? 1 : 0);
    },
  );

  it('says nothing when the profile’s records or claude’s own list cannot be read', () => {
    switchPlugin('home/.claude/settings.json', true);
    expect(startTurn().noticesAfter(undefined)).toEqual([]);

    writeFileSync(join(home, '.claude/plugins/known_marketplaces.json'), '{');
    const { settings, noticesAfter } = startTurn();
    expect(settings.enabledPlugins).toEqual({ [KEY]: false });
    expect(noticesAfter([])).toEqual([]);
  });

  it('starts a turn in a worktree whose .git cannot be read', () => {
    switchPlugin('home/.claude/settings.json', true);
    const pointer = join(root, 'tree/.git');
    chmodSync(pointer, 0o000);
    expect(
      startTurn({ cwd: join(root, 'tree') }).settings.enabledPlugins,
    ).toEqual({ [KEY]: false });
    rmSync(pointer);
  });

  it('warns when claude loaded it all the same', () => {
    switchPlugin('home/.claude/settings.json', true);
    expect(startTurn().noticesAfter([KEY])).toEqual([
      expect.objectContaining({
        severity: 'warning',
        oncePerRun: `answering-plugin-on:${KEY}`,
      }),
    ]);
  });

  it('starts a new process once the plugin is switched on mid-run, and keeps the one it has otherwise', async () => {
    const { spawn, child } = fakeSpawn();
    const input: AgentTurnInput = {
      prompt: 'p',
      cwd: repo,
      approvalMode: 'ask',
    };
    const session = new ClaudeAdapter({
      spawn,
      homeDir: home,
      waitForMcpServers: false,
    }).startSession(input, { runScoped: true });
    const served = async (): Promise<boolean> => {
      const turn = session.startTurn({ ...input }, () => undefined);
      child.stdout.emitData(
        '{"type":"result","subtype":"success","is_error":false,"result":"ok","session_id":"s1"}\n',
      );
      await turn?.done;
      return turn !== null;
    };

    expect(await served()).toBe(true);
    expect(await served()).toBe(true);
    switchPlugin('home/.claude/settings.json', true);
    expect(await served()).toBe(false);
  });

  it('runs no hook at all for a title and a one-shot question', async () => {
    switchPlugin('home/.claude/settings.json', true);
    const asked: Record<string, unknown>[] = [];
    const adapter = new ClaudeAdapter({
      homeDir: home,
      groupSpawnFn: spawnAnswering('{"result":"ok"}', 4242, (args) =>
        asked.push(settingsOf(args)),
      ),
    });

    await adapter.generateTitle({
      opening: 'hi',
      reply: null,
      latest: null,
      configDir: null,
    });
    await adapter.askPlain({
      system: 'Answer.',
      prompt: 'hi',
      model: 'haiku',
      configDir: null,
    });

    expect(asked.map((settings) => settings.disableAllHooks)).toEqual([
      true,
      true,
    ]);
  });
});
