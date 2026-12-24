import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fakeSpawn } from '../../../__tests__/fake-child';
import type { AgentEvent, AgentTurnInput } from '../../adapter.types';
import { ClaudeAdapter } from '../claude.adapter';
import {
  type AnsweringPlugin,
  copyWithoutAnsweringHooks,
  readAnsweringPlugins,
  withoutAnsweringHooks,
} from './claude-permission-hooks.utils';

const KEY = 'live-view@market';
const ANSWERS = {
  type: 'command',
  command: 'view hook run --blocking',
  timeout: 86_400,
};
const WATCHES = { type: 'command', command: 'view hook run' };
const HOOKS = {
  hooks: {
    PreToolUse: [{ matcher: '', hooks: [WATCHES] }],
    PermissionRequest: [{ matcher: '', hooks: [ANSWERS] }],
  },
};

let root: string;
let home: string;
let cwd: string;
let pluginRoot: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'claude-permission-hooks-'));
  home = join(root, 'home');
  cwd = join(root, 'project');
  pluginRoot = join(root, 'plugins', 'live-view');
  mkdirSync(cwd, { recursive: true });
  installPlugin(join(home, '.claude'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
}

function installPlugin(profile: string): void {
  writeJson(join(profile, 'settings.json'), {
    enabledPlugins: { [KEY]: true },
  });
  writeJson(join(profile, 'plugins/installed_plugins.json'), {
    version: 2,
    plugins: { [KEY]: [{ scope: 'user', installPath: pluginRoot }] },
  });
  writeJson(join(pluginRoot, '.claude-plugin/plugin.json'), {
    name: 'live-view',
  });
  writeJson(join(pluginRoot, 'hooks/hooks.json'), HOOKS);
  mkdirSync(join(pluginRoot, 'skills/look'), { recursive: true });
  writeFileSync(join(pluginRoot, 'skills/look/SKILL.md'), 'look');
}

const read = (profile = join(home, '.claude')): AnsweringPlugin[] =>
  readAnsweringPlugins({ cwd, profileDir: profile });

describe('withoutAnsweringHooks', () => {
  it('takes out the hook that waits for a person and keeps every other', () => {
    expect(
      withoutAnsweringHooks({
        hooks: {
          ...HOOKS.hooks,
          PermissionRequest: [
            { matcher: 'Bash', hooks: [ANSWERS, WATCHES] },
            { matcher: '', hooks: [ANSWERS] },
          ],
        },
      }),
    ).toEqual({
      hooks: {
        PreToolUse: HOOKS.hooks.PreToolUse,
        PermissionRequest: [{ matcher: 'Bash', hooks: [WATCHES] }],
      },
    });
  });

  it.each([
    ['with no timeout, like the one Warp only notifies with', undefined],
    ['that must end within the CLI default', 600],
  ])('leaves a hook %s', (_name, timeout) => {
    expect(
      withoutAnsweringHooks({
        hooks: { PermissionRequest: [{ hooks: [{ ...WATCHES, timeout }] }] },
      }),
    ).toBeNull();
  });

  it('leaves a long hook of another event', () => {
    expect(
      withoutAnsweringHooks({ hooks: { PreToolUse: [{ hooks: [ANSWERS] }] } }),
    ).toBeNull();
  });
});

describe('readAnsweringPlugins', () => {
  it('names an enabled plugin with an answering hook', () => {
    expect(read()).toEqual([
      {
        name: 'live-view',
        root: pluginRoot,
        hooks: {
          hooks: { ...HOOKS.hooks, PermissionRequest: [] },
        },
        replaceable: true,
      },
    ]);
  });

  it('reads the config folder the run names, not another one', () => {
    const other = join(root, 'other-profile');
    mkdirSync(other);
    expect(read(other)).toEqual([]);
    installPlugin(other);
    expect(read(other)).toHaveLength(1);
  });

  it.each(['settings.json', 'settings.local.json'])(
    'leaves out a plugin the project switches off in %s',
    (file) => {
      writeJson(join(cwd, '.claude', file), {
        enabledPlugins: { [KEY]: false },
      });
      expect(read()).toEqual([]);
    },
  );

  it('leaves out a plugin the main checkout switches off, seen from a folder of its worktree', () => {
    const main = join(root, 'main');
    writeJson(join(main, '.claude/settings.local.json'), {
      enabledPlugins: { [KEY]: false },
    });
    mkdirSync(join(main, '.git/worktrees/project'), { recursive: true });
    writeFileSync(join(main, '.git/worktrees/project/commondir'), '../..\n');
    writeFileSync(
      join(cwd, '.git'),
      `gitdir: ${join(main, '.git/worktrees/project')}\n`,
    );
    cwd = join(cwd, 'packages/app');
    mkdirSync(cwd, { recursive: true });

    expect(read()).toEqual([]);
  });

  it('names a plugin only the project switches on', () => {
    writeJson(join(home, '.claude/settings.json'), {
      enabledPlugins: { [KEY]: false },
    });
    writeJson(join(cwd, '.claude/settings.json'), {
      enabledPlugins: { [KEY]: true },
    });
    expect(read()).toHaveLength(1);
  });

  it('names none while the settings switch every hook off', () => {
    writeJson(join(cwd, '.claude/settings.json'), { disableAllHooks: true });
    expect(read()).toEqual([]);
  });

  it('reads a plugin of a folder marketplace in place, where the CLI runs it from', () => {
    const market = join(root, 'market');
    const inPlace = join(market, 'plugins/live-view');
    writeJson(join(market, '.claude-plugin/marketplace.json'), {
      plugins: [{ name: 'live-view', source: './plugins/live-view' }],
    });
    writeJson(join(inPlace, '.claude-plugin/plugin.json'), {
      name: 'live-view',
    });
    writeJson(join(inPlace, 'hooks/hooks.json'), HOOKS);
    writeJson(join(home, '.claude/plugins/known_marketplaces.json'), {
      market: { source: { source: 'directory', path: market } },
    });

    expect(read().map((plugin) => plugin.root)).toEqual([inPlace]);
  });

  it.each([
    [
      'options of its own',
      { name: 'live-view', userConfig: { token: {} } },
      HOOKS,
    ],
    [
      'a data folder',
      { name: 'live-view' },
      {
        hooks: {
          ...HOOKS.hooks,
          Stop: [{ hooks: [{ command: '${CLAUDE_PLUGIN_DATA}/x' }] }],
        },
      },
    ],
    ['another name in its manifest', { name: 'renamed' }, HOOKS],
  ])('marks a plugin with %s as not replaceable', (_name, manifest, hooks) => {
    writeJson(join(pluginRoot, '.claude-plugin/plugin.json'), manifest);
    writeJson(join(pluginRoot, 'hooks/hooks.json'), hooks);
    expect(read().map((plugin) => plugin.replaceable)).toEqual([false]);
  });

  it('marks a plugin installed in two versions as not replaceable', () => {
    writeJson(join(home, '.claude/plugins/installed_plugins.json'), {
      plugins: {
        [KEY]: [
          { scope: 'user', installPath: pluginRoot },
          { scope: 'project', installPath: join(root, 'plugins/older') },
        ],
      },
    });
    expect(read().map((plugin) => plugin.replaceable)).toEqual([false]);
  });

  it('names none for files it cannot parse', () => {
    writeFileSync(join(pluginRoot, 'hooks/hooks.json'), '{');
    expect(read()).toEqual([]);
    writeFileSync(join(home, '.claude/settings.json'), '{');
    expect(read()).toEqual([]);
  });
});

describe('copyWithoutAnsweringHooks', () => {
  it('writes nothing through a link in the plugin to a file elsewhere', () => {
    const outside = join(root, 'hooks-elsewhere.json');
    writeJson(outside, HOOKS);
    const file = join(pluginRoot, 'hooks/hooks.json');
    rmSync(file);
    symlinkSync(outside, file);

    const copy = copyWithoutAnsweringHooks(read()[0]!);

    expect(JSON.parse(readFileSync(outside, 'utf8'))).toEqual(HOOKS);
    expect(
      JSON.parse(readFileSync(join(copy, 'hooks/hooks.json'), 'utf8')),
    ).toEqual({ hooks: { ...HOOKS.hooks, PermissionRequest: [] } });
  });

  it('refuses a plugin of too many files', () => {
    for (let i = 0; i < 500; i += 1) {
      writeFileSync(join(pluginRoot, `file-${i}`), '');
    }
    expect(() => copyWithoutAnsweringHooks(read()[0]!)).toThrow(/500 files/);
  });
});

describe('ClaudeAdapter — a plugin that answers permission requests', () => {
  const init = (source: string): string =>
    `${JSON.stringify({
      type: 'system',
      subtype: 'init',
      session_id: 's1',
      plugins: [{ name: 'live-view', path: '/p', source }],
    })}\n`;

  function startTurn(input: Partial<AgentTurnInput> = {}) {
    const { spawn, child, captured } = fakeSpawn();
    const events: AgentEvent[] = [];
    const handle = new ClaudeAdapter({ spawn, homeDir: home }).start(
      { prompt: 'p', cwd, approvalMode: 'ask', ...input },
      (event) => events.push(event),
    );
    const args = [...captured.args!];
    const at = args.indexOf('--plugin-dir');
    return {
      child,
      handle,
      copy: at === -1 ? null : args[at + 1]!,
      notices: () => events.filter((event) => event.type === 'notice'),
    };
  }

  it('hands the CLI a copy without that hook and never touches the plugin or the settings', async () => {
    const settings = join(home, '.claude/settings.json');
    const before = readFileSync(settings, 'utf8');
    const { child, handle, copy } = startTurn();

    expect(copy).not.toBeNull();
    expect(copy).not.toMatch(/\s/);
    expect(
      JSON.parse(readFileSync(join(copy!, 'hooks/hooks.json'), 'utf8')),
    ).toEqual({ hooks: { ...HOOKS.hooks, PermissionRequest: [] } });
    expect(readFileSync(join(copy!, 'skills/look/SKILL.md'), 'utf8')).toBe(
      'look',
    );
    expect(
      JSON.parse(readFileSync(join(pluginRoot, 'hooks/hooks.json'), 'utf8')),
    ).toEqual(HOOKS);
    expect(readFileSync(settings, 'utf8')).toBe(before);

    child.emit('close', 0, null);
    await handle.done;
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    expect(existsSync(copy!)).toBe(false);
  });

  it('leaves a turn that raises no permission request as it was', () => {
    expect(startTurn({ approvalMode: 'auto' }).copy).toBeNull();
    expect(startTurn({ approvalMode: undefined }).copy).toBeNull();
  });

  it('leaves a plugin with no such hook as it was', () => {
    writeJson(join(pluginRoot, 'hooks/hooks.json'), {
      hooks: { PermissionRequest: [{ hooks: [WATCHES] }] },
    });
    const { child, copy, notices } = startTurn();
    child.stdout.emitData(init(KEY));
    expect(copy).toBeNull();
    expect(notices()).toEqual([]);
  });

  it('says the hook is off once the CLI names the copy among its plugins, and once per process', async () => {
    const { child, notices } = startTurn();
    child.stdout.emitData(init('live-view@inline'));
    child.stdout.emitData(init('live-view@inline'));
    await expect.poll(notices).toEqual([
      expect.objectContaining({
        severity: 'info',
        oncePerRun: true,
        message: expect.stringContaining('The plugin live-view'),
      }),
    ]);
  });

  it('warns that the hook is still on when the CLI kept the installed plugin', async () => {
    const { child, notices } = startTurn();
    child.stdout.emitData(init(KEY));
    await expect.poll(notices).toEqual([
      expect.objectContaining({
        severity: 'warning',
        oncePerRun: true,
        message: expect.stringContaining('could not switch off'),
      }),
    ]);
  });

  it('starts a new process once the plugin is switched on mid-run, and keeps the one it has otherwise', async () => {
    const settings = join(home, '.claude/settings.json');
    writeJson(settings, {});
    const { spawn, child } = fakeSpawn();
    const input: AgentTurnInput = { prompt: 'p', cwd, approvalMode: 'ask' };
    const session = new ClaudeAdapter({
      spawn,
      homeDir: home,
      waitForMcpServers: false,
    }).startSession(input, { runScoped: true });
    const runTurn = async (): Promise<boolean> => {
      const turn = session.startTurn({ ...input }, () => undefined);
      child.stdout.emitData(
        '{"type":"result","subtype":"success","is_error":false,"result":"ok","session_id":"s1"}\n',
      );
      await turn?.done;
      return turn !== null;
    };

    expect(await runTurn()).toBe(true);
    expect(await runTurn()).toBe(true);
    writeJson(settings, { enabledPlugins: { [KEY]: true } });
    expect(await runTurn()).toBe(false);
    child.emit('close', 0, null);
  });
});
