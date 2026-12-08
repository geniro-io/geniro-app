import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { ScriptPolicyPlace } from '../../adapter.types';
import { ClaudeAdapter } from '../claude.adapter';
import type { ClaudeSettingsFile } from './claude-permission-rules.utils';
import { shellHooksOf } from './claude-shell-hooks.utils';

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

describe('ClaudeAdapter.readScriptShellHooks', () => {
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

    expect(await adapter().readScriptShellHooks(placeIn())).toEqual([
      {
        command: 'guard.sh',
        timeoutMs: 60_000,
        env: {},
        source: projectSettings,
      },
      { command: 'all.sh', timeoutMs: 5_000, env: {}, source: projectSettings },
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

    expect(await adapter().readScriptShellHooks(placeIn())).toEqual([
      {
        command: '${CLAUDE_PLUGIN_ROOT}/guard.sh',
        timeoutMs: 60_000,
        env: { CLAUDE_PLUGIN_ROOT: geniroRoot },
        source: 'plugin geniro-claude-harness@geniro',
      },
      {
        command: 'gk.sh',
        timeoutMs: 60_000,
        env: { CLAUDE_PLUGIN_ROOT: gitkrakenRoot },
        source: 'plugin gitkraken@market',
      },
    ]);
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

    expect(await adapter().readScriptShellHooks(placeIn())).toEqual([]);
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

    await expect(adapter().readScriptShellHooks(placeIn())).rejects.toThrow(
      /settings\.json runs a prompt hook/,
    );
  });

  it('refuses a settings file that cannot be parsed', async () => {
    mkdirSync(join(home, '.claude'), { recursive: true });
    writeFileSync(join(home, '.claude/settings.json'), '{ "hooks": ');

    await expect(adapter().readScriptShellHooks(placeIn())).rejects.toThrow(
      /settings\.json/,
    );
  });
});

describe('shellHooksOf', () => {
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
      shellHooksOf([managed, user], [plugin]).map((hook) => hook.command),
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
      shellHooksOf([hook('Bash|Monitor')], []).map((h) => h.command),
    ).toEqual(['Bash|Monitor']);
    expect(shellHooksOf([hook('Edit')], [])).toEqual([]);
    expect(shellHooksOf([hook('(')], [])).toEqual([]);
  });

  it('defaults a timeout that is not a positive number', () => {
    const timed = (timeout: unknown) =>
      file('/s.json', {
        hooks: {
          PreToolUse: [{ hooks: [{ type: 'command', command: 'x', timeout }] }],
        },
      });

    expect(shellHooksOf([timed(0)], []).map((h) => h.timeoutMs)).toEqual([
      60_000,
    ]);
    expect(shellHooksOf([timed('soon')], []).map((h) => h.timeoutMs)).toEqual([
      60_000,
    ]);
    expect(shellHooksOf([timed(2)], []).map((h) => h.timeoutMs)).toEqual([
      2_000,
    ]);
  });
});

describe('ClaudeAdapter.readScriptShellHooks, plugins without hooks', () => {
  it('reads an enabled plugin that ships no hooks file, or has no install record, as no hooks', async () => {
    writeJson(join(home, '.claude/settings.json'), {
      enabledPlugins: { 'bare@market': true, 'ghost@market': true },
    });
    writeJson(join(home, '.claude/plugins/installed_plugins.json'), {
      plugins: {
        'bare@market': [{ installPath: join(root, 'plugins', 'bare') }],
      },
    });

    expect(await adapter().readScriptShellHooks(placeIn())).toEqual([]);
  });
});

describe('shellHooksOf, malformed input', () => {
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

    expect(shellHooksOf([malformed], [])).toEqual([]);
  });

  it('reads a plugin file with no hooks object as no hooks', () => {
    expect(
      shellHooksOf(
        [],
        [{ key: 'm@m', installPath: '/m', file: { modules: [] } }],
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

    expect(shellHooksOf([numeric], [])).toEqual([]);
  });
});
