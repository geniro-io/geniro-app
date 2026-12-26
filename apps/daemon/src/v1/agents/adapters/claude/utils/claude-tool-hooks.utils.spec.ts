import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { fakeSpawn } from '../../../__tests__/fake-child';
import type {
  AgentTurnInput,
  LoadedPlugin,
  ScriptPolicyPlace,
} from '../../adapter.types';
import { ClaudeAdapter } from '../claude.adapter';
import { readLoadedPlugins } from './claude-loaded-hooks.utils';
import type { ClaudeSettingsFile } from './claude-permission-rules.utils';
import { toolHooksOf } from './claude-tool-hooks.utils';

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
  return { cwd, configDir, loadedHooks: { settings: [], plugins: [] } };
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

  it('runs each loaded plugin hooks with its install folder as CLAUDE_PLUGIN_ROOT', async () => {
    const geniroRoot = join(root, 'plugins', 'geniro');
    const gitkrakenRoot = join(root, 'plugins', 'gitkraken');
    const geniroHooks = {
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
    };
    const gitkrakenHooks = {
      hooks: {
        PreToolUse: [
          { matcher: '', hooks: [{ type: 'command', command: 'gk.sh' }] },
        ],
      },
    };
    writeJson(join(geniroRoot, 'hooks/hooks.json'), geniroHooks);
    writeJson(join(gitkrakenRoot, 'hooks/hooks.json'), gitkrakenHooks);

    expect(
      await adapter().readScriptHooks(
        {
          ...placeIn(),
          loadedHooks: {
            settings: [],
            plugins: [
              {
                key: 'geniro-claude-harness@geniro',
                installPath: geniroRoot,
                hooks: geniroHooks,
              },
              {
                key: 'gitkraken@market',
                installPath: gitkrakenRoot,
                hooks: gitkrakenHooks,
              },
            ],
          },
        },
        'command',
      ),
    ).toEqual([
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

  it('reads the hooks a process started now would hold, where none runs to tell what it loaded', async () => {
    const place = { cwd, configDir: null };
    const claude = adapter();
    writeJson(join(cwd, '.claude/settings.json'), {
      hooks: {
        PreToolUse: [{ hooks: [{ type: 'command', command: 'guard.sh' }] }],
      },
    });
    await expect(
      claude.readScriptHooks({ ...place, loadedHooks: null }, 'command'),
    ).rejects.toThrow('cannot tell');

    const hooks = await claude.readScriptHooks(
      { ...place, loadedHooks: claude.startingHooks(place) },
      'command',
    );

    expect(hooks.map(({ command }) => command)).toEqual(['guard.sh']);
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
  it('reads a loaded plugin that ships no hooks file as no hooks', async () => {
    const bare = {
      key: 'bare@market',
      installPath: join(root, 'plugins', 'bare'),
      hooks: null,
    };

    expect(
      await adapter().readScriptHooks(
        { ...placeIn(), loadedHooks: { settings: [], plugins: [bare] } },
        'command',
      ),
    ).toEqual([]);
  });
});

describe("ClaudeAdapter.readScriptHooks, the plugins the turn's process loaded", () => {
  const guard = 'guard@market';
  const guardHooks = {
    hooks: {
      PreToolUse: [{ hooks: [{ type: 'command', command: 'guard.sh' }] }],
    },
  };
  let guardRoot: string;

  beforeEach(() => {
    guardRoot = join(root, 'plugins', 'guard');
    writeJson(join(guardRoot, 'hooks/hooks.json'), guardHooks);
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
    (
      await adapter().readScriptHooks(
        { ...placeIn(), loadedHooks: { settings: [], plugins } },
        'command',
      )
    ).map((hook) => hook.command);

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
      await commandsWith([
        { key: guard, installPath: guardRoot, hooks: guardHooks },
      ]),
    ).toEqual(['guard.sh']);
  });

  it('runs what the process loaded beside what the plugin file holds now', async () => {
    const plugin = { key: guard, installPath: guardRoot, hooks: guardHooks };
    writeJson(join(guardRoot, 'hooks/hooks.json'), {
      hooks: {
        PreToolUse: [{ hooks: [{ type: 'command', command: 'newer.sh' }] }],
      },
    });
    expect(await commandsWith([plugin])).toEqual(['guard.sh', 'newer.sh']);

    rmSync(join(guardRoot, 'hooks'), { recursive: true });
    expect(await commandsWith([plugin])).toEqual(['guard.sh']);
  });

  it('refuses while nobody knows which plugins the process loaded', async () => {
    await expect(commandsWith(null)).rejects.toThrow(/which plugins/);
    writeJson(join(home, '.claude/settings.json'), {});
    await expect(commandsWith(null)).rejects.toThrow(/which plugins/);
  });

  it('needs no plugin list only where every hook was and is switched off', async () => {
    const off = { disableAllHooks: true };
    const path = join(cwd, '.claude/settings.json');
    const read = (settings: Record<string, unknown>) =>
      adapter().readScriptHooks(
        {
          ...placeIn(),
          loadedHooks: {
            settings: [{ path, managed: false, settings }],
            plugins: null,
          },
        },
        'command',
      );
    writeJson(path, off);
    expect(await read(off)).toEqual([]);
    await expect(read({})).rejects.toThrow(/which plugins/);

    writeJson(path, {});
    await expect(read(off)).rejects.toThrow(/which plugins/);
  });

  it('refuses for a process nobody knows the hooks of, all hooks switched off or not', async () => {
    writeJson(join(cwd, '.claude/settings.json'), { disableAllHooks: true });

    await expect(
      adapter().readScriptHooks({ ...placeIn(), loadedHooks: null }, 'command'),
    ).rejects.toThrow(/which hooks/);
  });

  describe('when init does not name them', () => {
    const TURN = (): AgentTurnInput => ({
      prompt: 'go',
      cwd,
      approvalMode: 'auto',
      allowUserQuestions: true,
    });
    const started = () => {
      const { spawn, child } = fakeSpawn();
      const claude = new ClaudeAdapter({
        spawn,
        homeDir: home,
        waitForMcpServers: false,
      });
      const session = claude.startSession(TURN(), { runScoped: true });
      session.startTurn(TURN(), () => {});
      return {
        held: () => session.loadedHooks,
        init: (plugins?: unknown): void =>
          child.stdout.emitData(
            `${JSON.stringify({ type: 'system', subtype: 'init', session_id: 's1', plugins })}\n`,
          ),
        commands: async (): Promise<string[]> =>
          (
            await claude.readScriptHooks(
              { ...placeIn(), loadedHooks: session.loadedHooks },
              'command',
            )
          ).map((hook) => hook.command),
      };
    };
    const forgetGuard = (): void =>
      writeJson(join(home, '.claude/settings.json'), {});

    it.each([
      ['no list', undefined],
      ['a list with a plugin it cannot place', [{ name: 'guard' }]],
    ])(
      'keeps the guard that was on when the process started, given %s, once the settings forget it',
      async (_label, plugins) => {
        const { init, commands } = started();
        init(plugins);
        expect(await commands()).toEqual(['guard.sh']);

        forgetGuard();
        expect(await commands()).toEqual(['guard.sh']);
      },
    );

    const projectHook = (command: string) => ({
      hooks: {
        PreToolUse: [{ hooks: [{ type: 'command', command }] }],
      },
    });
    const named = () => [{ name: 'guard', source: guard, path: guardRoot }];

    it.each([
      ['the project', () => join(cwd, '.claude/settings.json')],
      ['its local file', () => join(cwd, '.claude/settings.local.json')],
      ['the profile', () => join(home, '.claude/settings.json')],
    ])(
      'keeps every hook the process started with once %s switches all hooks off',
      async (_label, path) => {
        writeJson(join(cwd, '.claude/settings.json'), projectHook('own.sh'));
        const { init, commands } = started();
        init(named());

        writeJson(path(), { disableAllHooks: true });
        expect(await commands()).toEqual(['own.sh', 'guard.sh']);
      },
    );

    it('holds of the settings only what they say about hooks', () => {
      writeJson(join(cwd, '.claude/settings.json'), {
        ...projectHook('own.sh'),
        env: { TOKEN: 'secret' },
      });
      const { init, held } = started();
      init(named());

      expect(JSON.stringify(held())).toContain('own.sh');
      expect(JSON.stringify(held())).not.toContain('secret');
    });

    it('keeps a settings hook removed since, and adds one written since', async () => {
      writeJson(join(cwd, '.claude/settings.json'), projectHook('own.sh'));
      const { init, commands } = started();
      init(named());

      writeJson(join(cwd, '.claude/settings.json'), projectHook('new.sh'));
      expect(await commands()).toEqual(['own.sh', 'guard.sh', 'new.sh']);
    });

    it('runs none where the settings switched all hooks off before the process started, until they no longer do', async () => {
      writeJson(join(cwd, '.claude/settings.json'), { disableAllHooks: true });
      const { init, commands } = started();
      init(named());
      expect(await commands()).toEqual([]);

      writeJson(join(cwd, '.claude/settings.json'), {});
      expect(await commands()).toEqual(['guard.sh']);
    });

    it('keeps the plugins an earlier init of the process named', async () => {
      forgetGuard();
      const { init, commands } = started();
      init([{ name: 'guard', source: guard, path: guardRoot }]);
      init();

      expect(await commands()).toEqual(['guard.sh']);
    });

    it('counts a plugin one file switches on and another off, every install of it', async () => {
      const older = join(root, 'plugins', 'guard-older');
      writeJson(join(older, 'hooks/hooks.json'), {
        hooks: {
          PreToolUse: [{ hooks: [{ type: 'command', command: 'older.sh' }] }],
        },
      });
      writeJson(join(cwd, '.claude/settings.json'), {
        enabledPlugins: { [guard]: false },
      });
      writeJson(join(home, '.claude/plugins/installed_plugins.json'), {
        plugins: {
          [guard]: [{ installPath: guardRoot }, { installPath: older }],
        },
      });
      const { init, commands } = started();
      init();

      expect(await commands()).toEqual(['guard.sh', 'older.sh']);
    });

    it.each([
      [
        'a settings file could not be read',
        (): void => writeFileSync(join(home, '.claude/settings.json'), '{ "'),
      ],
      [
        'a plugin switched on has no install record',
        (): void =>
          writeJson(join(home, '.claude/plugins/installed_plugins.json'), {}),
      ],
    ])('refuses when %s as the process started', async (_label, break_) => {
      break_();
      const { init, commands } = started();
      init();
      writeJson(join(home, '.claude/settings.json'), {});

      await expect(commands()).rejects.toThrow(/which plugins/);
    });

    it('keeps the hooks a named plugin was loaded with, on every later init', async () => {
      const { init, commands } = started();
      const named = [{ name: 'guard', source: guard, path: guardRoot }];
      init(named);
      writeJson(join(guardRoot, 'hooks/hooks.json'), { hooks: {} });
      expect(await commands()).toEqual(['guard.sh']);

      init(named);
      expect(await commands()).toEqual(['guard.sh']);
    });

    it('takes a list init names over what the files switched on', async () => {
      const { init, commands } = started();
      init([]);

      expect(await commands()).toEqual([]);
    });
  });

  it('refuses when the hooks file of a loaded plugin cannot be parsed', async () => {
    writeFileSync(join(guardRoot, 'hooks/hooks.json'), '{ "hooks": ');

    await expect(
      commandsWith([{ key: guard, installPath: guardRoot, hooks: guardHooks }]),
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
