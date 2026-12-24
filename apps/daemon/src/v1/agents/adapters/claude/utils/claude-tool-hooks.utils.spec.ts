import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { LoadedPlugin, ScriptPolicyPlace } from '../../adapter.types';
import { ClaudeAdapter } from '../claude.adapter';
import type { ClaudeSettingsFile } from './claude-permission-rules.utils';
import { readLoadedPlugins, toolHooksOf } from './claude-tool-hooks.utils';

let root: string;
let home: string;
let cwd: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'claude-script-hooks-'));
  home = join(root, 'home');
  cwd = join(root, 'project');
  mkdirSync(home, { recursive: true });
  mkdirSync(cwd, { recursive: true });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value));
}

function placeIn(configDir: string | null = null): ScriptPolicyPlace {
  return { cwd, configDir };
}

const adapter = (): ClaudeAdapter => new ClaudeAdapter({ homeDir: home });

describe('ClaudeAdapter.readScriptHooks', () => {
  it('runs the settings hooks that match Bash, with the default timeout', async () => {
    const projectSettings = join(cwd, '.claude/settings.json');
    writeJson(projectSettings, {
      hooks: {
        PreToolUse: [
          {
            matcher: 'Bash',
            hooks: [{ type: 'command', command: 'guard.sh' }],
          },
          { matcher: 'Edit', hooks: [{ type: 'command', command: 'skip.sh' }] },
          { hooks: [{ type: 'command', command: 'all.sh', timeout: 5 }] },
        ],
      },
    });

    expect(await adapter().readScriptHooks(placeIn(), 'command')).toEqual([
      {
        command: 'guard.sh',
        timeoutMs: 600_000,
        env: {},
        source: projectSettings,
        toolName: 'Bash',
      },
      {
        command: 'all.sh',
        timeoutMs: 5_000,
        env: {},
        source: projectSettings,
        toolName: 'Bash',
      },
    ]);
  });

  it('runs an enabled plugin hooks with its install folder as CLAUDE_PLUGIN_ROOT and ignores a disabled one', async () => {
    const geniroRoot = join(root, 'plugins', 'geniro');
    const gitkrakenRoot = join(root, 'plugins', 'gitkraken');
    const disabledRoot = join(root, 'plugins', 'disabled');
    writeJson(join(home, '.claude/settings.json'), {
      enabledPlugins: {
        'geniro-claude-harness@geniro': true,
        'disabled@market': false,
      },
    });
    writeJson(join(cwd, '.claude/settings.json'), {
      enabledPlugins: { 'gitkraken@market': true },
    });
    writeJson(join(home, '.claude/plugins/installed_plugins.json'), {
      version: 2,
      plugins: {
        'geniro-claude-harness@geniro': [
          { scope: 'user', installPath: geniroRoot },
        ],
        'gitkraken@market': [{ scope: 'user', installPath: gitkrakenRoot }],
        'disabled@market': [{ scope: 'user', installPath: disabledRoot }],
      },
    });
    writeJson(join(geniroRoot, 'hooks/hooks.json'), {
      hooks: {
        PreToolUse: [
          {
            matcher: 'Bash|Monitor|PowerShell',
            hooks: [
              { type: 'command', command: '${CLAUDE_PLUGIN_ROOT}/guard.sh' },
            ],
          },
        ],
      },
    });
    writeJson(join(gitkrakenRoot, 'hooks/hooks.json'), {
      hooks: {
        PreToolUse: [
          { matcher: '', hooks: [{ type: 'command', command: 'gk.sh' }] },
        ],
      },
    });
    writeJson(join(disabledRoot, 'hooks/hooks.json'), {
      hooks: {
        PreToolUse: [{ hooks: [{ type: 'command', command: 'never.sh' }] }],
      },
    });

    expect(await adapter().readScriptHooks(placeIn(), 'command')).toEqual([
      {
        command: '${CLAUDE_PLUGIN_ROOT}/guard.sh',
        timeoutMs: 600_000,
        env: { CLAUDE_PLUGIN_ROOT: geniroRoot },
        source: 'plugin geniro-claude-harness@geniro',
        toolName: 'Bash',
      },
      {
        command: 'gk.sh',
        timeoutMs: 600_000,
        env: { CLAUDE_PLUGIN_ROOT: gitkrakenRoot },
        source: 'plugin gitkraken@market',
        toolName: 'Bash',
      },
    ]);
  });

  it('reads the hooks matching Edit for a file edit and Write for a file write, each told its tool', async () => {
    const projectSettings = join(cwd, '.claude/settings.json');
    writeJson(projectSettings, {
      hooks: {
        PreToolUse: [
          { matcher: 'Bash', hooks: [{ type: 'command', command: 'sh.sh' }] },
          {
            matcher: 'Edit|MultiEdit',
            hooks: [{ type: 'command', command: 'edit.sh' }],
          },
          {
            matcher: 'Write',
            hooks: [{ type: 'command', command: 'write.sh' }],
          },
        ],
      },
    });

    expect(
      (await adapter().readScriptHooks(placeIn(), 'edit')).map((hook) => [
        hook.command,
        hook.toolName,
      ]),
    ).toEqual([['edit.sh', 'Edit']]);
    expect(
      (await adapter().readScriptHooks(placeIn(), 'write')).map((hook) => [
        hook.command,
        hook.toolName,
      ]),
    ).toEqual([['write.sh', 'Write']]);
  });

  it('reads nothing when a settings file disables every hook', async () => {
    writeJson(join(home, '.claude/settings.json'), {
      hooks: {
        PreToolUse: [{ hooks: [{ type: 'command', command: 'guard.sh' }] }],
      },
    });
    writeJson(join(cwd, '.claude/settings.local.json'), {
      disableAllHooks: true,
    });

    expect(await adapter().readScriptHooks(placeIn(), 'command')).toEqual([]);
  });

  it('refuses a matching hook of a type Geniro cannot run, naming its source', async () => {
    const projectSettings = join(cwd, '.claude/settings.json');
    writeJson(projectSettings, {
      hooks: {
        PreToolUse: [
          { matcher: 'Bash', hooks: [{ type: 'prompt', prompt: 'check' }] },
        ],
      },
    });

    await expect(
      adapter().readScriptHooks(placeIn(), 'command'),
    ).rejects.toThrow(/settings\.json runs a prompt hook/);
  });

  it('refuses a settings file that cannot be parsed', async () => {
    mkdirSync(join(home, '.claude'), { recursive: true });
    writeFileSync(join(home, '.claude/settings.json'), '{ "hooks": ');

    await expect(
      adapter().readScriptHooks(placeIn(), 'command'),
    ).rejects.toThrow(/settings\.json/);
  });
});

describe('toolHooksOf', () => {
  const file = (
    path: string,
    settings: Record<string, unknown>,
    managed = false,
  ): ClaudeSettingsFile => ({ path, folder: '/', managed, settings });

  it('runs only the managed file hooks when it allows managed hooks only', () => {
    const managed = file(
      '/managed.json',
      {
        allowManagedHooksOnly: true,
        hooks: {
          PreToolUse: [{ hooks: [{ type: 'command', command: 'managed.sh' }] }],
        },
      },
      true,
    );
    const user = file('/user.json', {
      hooks: {
        PreToolUse: [{ hooks: [{ type: 'command', command: 'user.sh' }] }],
      },
    });
    const plugin = {
      key: 'p@m',
      installPath: '/p',
      file: {
        hooks: {
          PreToolUse: [{ hooks: [{ type: 'command', command: 'plugin.sh' }] }],
        },
      },
    };

    expect(
      toolHooksOf([managed, user], [plugin], 'Bash').map(
        (hook) => hook.command,
      ),
    ).toEqual(['managed.sh']);
  });

  it('matches a matcher as a regex over Bash and skips one that is not a valid pattern', () => {
    const hook = (matcher: string) =>
      file('/s.json', {
        hooks: {
          PreToolUse: [
            { matcher, hooks: [{ type: 'command', command: matcher }] },
          ],
        },
      });

    expect(
      toolHooksOf([hook('Bash|Monitor')], [], 'Bash').map((h) => h.command),
    ).toEqual(['Bash|Monitor']);
    expect(toolHooksOf([hook('Edit')], [], 'Bash')).toEqual([]);
    expect(toolHooksOf([hook('(')], [], 'Bash')).toEqual([]);
  });

  it('defaults a timeout that is not a positive number', () => {
    const timed = (timeout: unknown) =>
      file('/s.json', {
        hooks: {
          PreToolUse: [{ hooks: [{ type: 'command', command: 'x', timeout }] }],
        },
      });

    expect(toolHooksOf([timed(0)], [], 'Bash').map((h) => h.timeoutMs)).toEqual(
      [600_000],
    );
    expect(
      toolHooksOf([timed('soon')], [], 'Bash').map((h) => h.timeoutMs),
    ).toEqual([600_000]);
    expect(toolHooksOf([timed(2)], [], 'Bash').map((h) => h.timeoutMs)).toEqual(
      [2_000],
    );
  });
});

describe('ClaudeAdapter.readScriptHooks, plugins without hooks', () => {
  it('reads an enabled plugin that ships no hooks file, or has no install record, as no hooks', async () => {
    writeJson(join(home, '.claude/settings.json'), {
      enabledPlugins: { 'bare@market': true, 'ghost@market': true },
    });
    writeJson(join(home, '.claude/plugins/installed_plugins.json'), {
      plugins: {
        'bare@market': [{ installPath: join(root, 'plugins', 'bare') }],
      },
    });

    expect(await adapter().readScriptHooks(placeIn(), 'command')).toEqual([]);
  });
});

describe("ClaudeAdapter.readScriptHooks, the plugins the turn's process loaded", () => {
  const guard = 'guard@market';
  let guardRoot: string;

  beforeEach(() => {
    guardRoot = join(root, 'plugins', 'guard');
    writeJson(join(guardRoot, 'hooks/hooks.json'), {
      hooks: {
        PreToolUse: [{ hooks: [{ type: 'command', command: 'guard.sh' }] }],
      },
    });
    writeJson(join(home, '.claude/settings.json'), {
      enabledPlugins: { [guard]: true },
    });
    writeJson(join(home, '.claude/plugins/installed_plugins.json'), {
      plugins: { [guard]: [{ installPath: guardRoot }] },
    });
  });

  const commandsWith = async (
    plugins: readonly LoadedPlugin[] | null,
  ): Promise<string[]> =>
    (await adapter().readScriptHooks({ ...placeIn(), plugins }, 'command')).map(
      (hook) => hook.command,
    );

  it('runs no hook of a plugin the project switched off, which the process did not load', async () => {
    writeJson(join(cwd, '.claude/settings.json'), {
      enabledPlugins: { [guard]: false },
      hooks: {
        PreToolUse: [{ hooks: [{ type: 'command', command: 'own.sh' }] }],
      },
    });

    expect(await commandsWith([])).toEqual(['own.sh']);
  });

  it('goes on running the hooks of a loaded plugin a file switched off since', async () => {
    writeJson(join(cwd, '.claude/settings.local.json'), {
      enabledPlugins: { [guard]: false },
    });

    expect(
      await commandsWith([{ key: guard, installPath: guardRoot }]),
    ).toEqual(['guard.sh']);
  });

  it('runs the hooks from the folder the process loaded the plugin from', async () => {
    const inPlace = join(root, 'marketplace', 'guard');
    writeJson(join(inPlace, 'hooks/hooks.json'), {
      hooks: {
        PreToolUse: [{ hooks: [{ type: 'command', command: 'newer.sh' }] }],
      },
    });

    expect(await commandsWith([{ key: guard, installPath: inPlace }])).toEqual([
      'newer.sh',
    ]);
  });

  it('runs the hooks of every plugin a file switches on while the process has not said what it loaded', async () => {
    writeJson(join(cwd, '.claude/settings.json'), {
      enabledPlugins: { [guard]: false },
    });

    expect(await commandsWith(null)).toEqual(['guard.sh']);
  });

  it('refuses when the hooks file of a loaded plugin cannot be parsed', async () => {
    writeFileSync(join(guardRoot, 'hooks/hooks.json'), '{ "hooks": ');

    await expect(
      commandsWith([{ key: guard, installPath: guardRoot }]),
    ).rejects.toThrow(/hooks\.json/);
  });
});

describe('readLoadedPlugins', () => {
  const guard = { name: 'guard', source: 'guard@market', path: '/p/guard' };

  it('reads each plugin init names with its folder, without the built-in ones', () => {
    expect(
      readLoadedPlugins({
        plugins: [
          guard,
          { name: 'flag', source: 'flag@builtin', path: 'builtin' },
        ],
      }),
    ).toEqual([{ key: 'guard@market', installPath: '/p/guard' }]);
    expect(readLoadedPlugins({ plugins: [] })).toEqual([]);
  });

  it('reads nothing from an init without the list, or with a plugin it cannot place', () => {
    expect(readLoadedPlugins({})).toBeNull();
    for (const unplaced of [
      { name: 'guard', path: '/p/guard' },
      { name: 'guard', source: 'guard@market' },
      { name: 'guard', source: 'guard@market', path: 'guard' },
      'guard',
    ]) {
      expect(readLoadedPlugins({ plugins: [guard, unplaced] })).toBeNull();
    }
  });
});

describe('toolHooksOf, malformed input', () => {
  it('skips a malformed group, hook or command rather than running it', () => {
    const malformed = {
      path: '/s.json',
      folder: '/',
      managed: false,
      settings: {
        hooks: {
          PreToolUse: [
            'not a group',
            { hooks: 'not a list' },
            {
              hooks: [
                'not a hook',
                { type: 'command' },
                { type: 'command', command: 7 },
              ],
            },
          ],
        },
      },
    };

    expect(toolHooksOf([malformed], [], 'Bash')).toEqual([]);
  });

  it('reads a plugin file with no hooks object as no hooks', () => {
    expect(
      toolHooksOf(
        [],
        [{ key: 'm@m', installPath: '/m', file: { modules: [] } }],
        'Bash',
      ),
    ).toEqual([]);
  });

  it('skips a matcher that is not text', () => {
    const numeric = {
      path: '/s.json',
      folder: '/',
      managed: false,
      settings: {
        hooks: {
          PreToolUse: [
            { matcher: 7, hooks: [{ type: 'command', command: 'x' }] },
          ],
        },
      },
    };

    expect(toolHooksOf([numeric], [], 'Bash')).toEqual([]);
  });
});
