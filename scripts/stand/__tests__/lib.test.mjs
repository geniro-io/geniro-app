import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';

import {
  KILL_CAP,
  callerProcesses,
  buildKillList,
  clickLine,
  clickTargetProbe,
  checkWorktreeFacts,
  descendantsOf,
  isRealProfile,
  isScratchProfile,
  parseBootArgs,
  parseLsofCwd,
  parsePsTable,
  parseSlot,
  parseViteUrl,
  pickSlot,
  forgetLoginProfiles,
  linkStandLogins,
  prepareStandHome,
  prepareStandKeychain,
  rememberLoginProfile,
  removeStandLogins,
  isStandAlive,
  protectedReason,
  resolveWorktree,
  splitSeedList,
  sameProcess,
  scrubbedEnv,
  STAND_AGENT_KINDS,
  STAND_AGENTS_OFF_DIR,
  STAND_AGENTS_OFF_SCRIPT,
  STAND_RENDERER_SETTLE,
  assertWorkingAgentRunnable,
  standAgentsOffPath,
  writeStandAgentsOff,
  writeStandProfileSettings,
  standHomeDir,
  standProfilesOf,
  standSettings,
  standUiEnv,
  slotPorts,
  worktreeKey,
  withStandMode,
  STANDS_ROOT,
} from '../lib.mjs';

const HOME = '/Users/dev';
const PROFILE = '/var/tmp/geniro-stands/stand-slot0';
const WT = '/Users/dev/Library/Application Support/Geniro/worktrees/0b22';

describe('slots', () => {
  it('maps a slot to its daemon and CDP ports', () => {
    assert.deepEqual(slotPorts(0), { daemon: 47625, cdp: 9333 });
    assert.deepEqual(slotPorts(3), { daemon: 47655, cdp: 9363 });
  });

  it('picks the lowest slot where neither port listens', () => {
    const busy = new Set([47625, 9343]);
    assert.equal(
      pickSlot((port) => busy.has(port)),
      2,
    );
  });

  it('answers null when every slot is taken', () => {
    assert.equal(
      pickSlot(() => true),
      null,
    );
  });

  it('accepts slots 0-9 only', () => {
    assert.equal(parseSlot(undefined), undefined);
    assert.equal(parseSlot('9'), 9);
    assert.throws(() => parseSlot('10'), /0-9/);
    assert.throws(() => parseSlot('1.5'), /0-9/);
  });
});

describe('profiles', () => {
  it('recognises the installed app profile and its children', () => {
    assert.equal(
      isRealProfile(`${HOME}/Library/Application Support/Geniro`, HOME),
      true,
    );
    assert.equal(isRealProfile(`${HOME}/.geniro/sub`, HOME), true);
  });

  it('does not mistake a sibling folder for the real profile', () => {
    assert.equal(
      isRealProfile(`${HOME}/Library/Application Support/Geniro-dev`, HOME),
      false,
    );
    assert.equal(
      isRealProfile('/var/folders/x/T/geniro-stands/a-slot0', HOME),
      false,
    );
  });

  it('takes only folders under the stands root as scratch profiles', () => {
    assert.equal(isScratchProfile(join(STANDS_ROOT, 'a-slot0')), true);
    assert.equal(isScratchProfile(STANDS_ROOT), false);
    assert.equal(isScratchProfile(`${STANDS_ROOT}-other/a-slot0`), false);
    assert.equal(
      isScratchProfile(join(STANDS_ROOT, '..', 'elsewhere')),
      false,
    );
    assert.equal(
      isScratchProfile(`${HOME}/Library/Application Support/Geniro`),
      false,
    );
  });

  it('keys a worktree by a safe name and a hash of its full path', () => {
    const key = worktreeKey(WT);
    assert.match(key, /^0b22-[0-9a-f]{8}$/);
    assert.notEqual(worktreeKey('/a/0b22'), key);
  });
});

describe('worktree guard', () => {
  const linked = {
    home: HOME,
    toplevel: WT,
    gitDir: '/repo/.git/worktrees/0b22',
    commonDir: '/repo/.git',
  };

  it('accepts a linked worktree whose path has spaces', () => {
    assert.equal(checkWorktreeFacts({ path: WT, ...linked }), null);
  });

  it('refuses an empty or relative path', () => {
    assert.match(checkWorktreeFacts({ path: '', ...linked }), /absolute/);
    assert.match(
      checkWorktreeFacts({ path: 'apps/ui', ...linked }),
      /absolute/,
    );
  });

  it('refuses the root and the home folder', () => {
    assert.match(
      checkWorktreeFacts({ path: '/', ...linked }),
      /not a worktree/,
    );
    assert.match(
      checkWorktreeFacts({ path: HOME, ...linked }),
      /not a worktree/,
    );
  });

  it('refuses a folder below a worktree root', () => {
    assert.match(
      checkWorktreeFacts({ path: `${WT}/apps`, ...linked }),
      /not a worktree root/,
    );
  });

  it('refuses the main checkout', () => {
    assert.match(
      checkWorktreeFacts({
        path: '/repo',
        home: HOME,
        toplevel: '/repo',
        gitDir: '.git',
        commonDir: '.git',
      }),
      /main checkout/,
    );
  });

  it('refuses a folder outside git', () => {
    assert.match(
      checkWorktreeFacts({ path: '/tmp/x', home: HOME, toplevel: null }),
      /not inside a git checkout/,
    );
  });
});

describe('log and process parsing', () => {
  it('reads the vite URL through colour codes', () => {
    const log =
      '\u001b[32m  ➜\u001b[39m  \u001b[1mLocal\u001b[22m:   \u001b[36mhttp://localhost:\u001b[1m5174\u001b[22m/\u001b[39m\n';
    assert.equal(parseViteUrl(log), 'http://localhost:5174/');
    assert.equal(parseViteUrl('building...'), null);
  });

  it('keeps only cwd entries inside the worktree, deleted ones included', () => {
    const text = [
      'p10',
      `n${WT}`,
      'p11',
      `n${WT}/apps/ui`,
      'p12',
      `n${WT}-other`,
      'p13',
      `n${WT}/apps (deleted)`,
      'p14',
      'n/',
    ].join('\n');
    assert.deepEqual(parseLsofCwd(text, WT), [10, 11, 13]);
  });

  it('parses ps rows whose command holds spaces', () => {
    const table = parsePsTable(
      `  101     1   101   501 Sat Nov 28 15:56:01 2026 /a b/Electron Helper (Renderer) --type=renderer\n`,
    );
    assert.deepEqual(table.get(101), {
      pid: 101,
      ppid: 1,
      pgid: 101,
      uid: 501,
      started: 'Sat Nov 28 15:56:01 2026',
      command: '/a b/Electron Helper (Renderer) --type=renderer',
    });
  });
});

const proc = (pid, ppid, command, uid = 501, pgid = pid) => [
  pid,
  { pid, ppid, pgid, uid, started: 'Sat Nov 28 10:00:00 2026', command },
];

describe('kill list', () => {
  const table = new Map([
    proc(1, 0, '/sbin/launchd', 0),
    proc(50, 1, '/bin/zsh'),
    proc(60, 50, '/Users/dev/.local/bin/claude --print'),
    proc(61, 60, '/bin/zsh -c node stop.mjs'),
    proc(62, 61, 'node stop.mjs', 501, 62),
    proc(63, 61, 'tail -5', 501, 62),
    proc(64, 62, 'ps -axww', 0, 62),
    proc(
      100,
      1,
      `node ${WT}/node_modules/electron-vite/bin/electron-vite.js dev`,
    ),
    proc(
      101,
      100,
      `${WT}/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron .`,
    ),
    proc(
      102,
      101,
      `${WT}/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron ${WT}/apps/daemon/dist/main.js`,
    ),
    proc(103, 102, 'claude -p --model haiku'),
    proc(104, 102, '/bin/sh -c sleep 600'),
    proc(200, 1, '/Applications/Geniro.app/Contents/MacOS/Geniro'),
    proc(300, 1, '/usr/sbin/cron', 0),
  ]);
  const keep = callerProcesses(table, 62);

  it('walks descendants of every root', () => {
    assert.deepEqual(
      [...descendantsOf(table, [100])].sort((a, b) => a - b),
      [100, 101, 102, 103, 104],
    );
  });

  it('signals the stand tree and keeps the caller, agent CLIs and other users', () => {
    const { kill, kept, overCap } = buildKillList(table, [50, 100, 300], {
      uid: 501,
      keep,
    });
    assert.deepEqual(
      kill.map((p) => p.pid),
      [100, 101, 102, 104],
    );
    assert.deepEqual(
      kept.map((p) => [p.pid, p.reason]),
      [
        [50, 'the caller: this script, its pipeline or an ancestor'],
        [103, 'agent CLI, Geniro.app or container runtime'],
        [300, 'owned by another user'],
      ],
    );
    assert.equal(overCap, false);
  });

  it('keeps the grok agent CLI and everything under it', () => {
    const agent = new Map([
      ...table,
      proc(410, 1, '/Users/dev/.grok/bin/grok agent --no-leader stdio'),
      proc(411, 410, 'node grok-helper.js'),
    ]);
    const { kill, kept } = buildKillList(agent, [410, 411], {
      uid: 501,
      keep: new Set(),
    });
    assert.deepEqual(kill, []);
    assert.deepEqual(
      kept.map((p) => p.pid),
      [410, 411],
    );
  });

  it('keeps everything under an agent CLI, found by cwd or not', () => {
    const agent = new Map([
      ...table,
      proc(400, 1, '/Users/dev/.local/share/claude/versions/2.1.331 --resume'),
      proc(401, 400, '/bin/zsh -c pnpm dev'),
      proc(402, 401, 'node vite'),
      proc(403, 400, 'node mcp-server.js'),
    ]);
    const { kill, kept } = buildKillList(agent, [400, 401, 403], {
      uid: 501,
      keep: new Set(),
    });
    assert.deepEqual(kill, []);
    assert.deepEqual(
      kept.map((p) => p.pid),
      [400, 401, 403],
    );
    assert.match(kept[1].reason, /under a protected process \(400/);
  });

  it('follows roots the caller spawned itself even under its own agent', () => {
    const own = new Map([
      ...table,
      proc(70, 62, 'node electron-vite.js dev', 501, 70),
      proc(71, 70, 'Electron .', 501, 70),
    ]);
    const options = { uid: 501, keep: callerProcesses(own, 62) };
    assert.deepEqual(
      buildKillList(own, [70], { ...options, trustRoots: true }).kill.map(
        (p) => p.pid,
      ),
      [70, 71],
    );
    assert.deepEqual(buildKillList(own, [70], options).kill, []);
  });

  it('never lists an installed application', () => {
    const { kill, kept } = buildKillList(table, [200], {
      uid: 501,
      keep: new Set(),
    });
    assert.deepEqual(kill, []);
    assert.equal(kept[0].reason, 'system or installed application');
  });

  it('flags a list over the cap', () => {
    const big = new Map([proc(1000, 1, 'node root')]);
    for (let pid = 1001; pid <= 1000 + KILL_CAP; pid++) {
      big.set(pid, {
        pid,
        ppid: 1000,
        uid: 501,
        started: 'x',
        command: 'node child',
      });
    }
    assert.equal(
      buildKillList(big, [1000], { uid: 501, keep: new Set() }).overCap,
      true,
    );
  });

  it('treats a reused pid as another process', () => {
    const [, recorded] = proc(101, 100, 'Electron');
    const reused = new Map([
      [101, { ...recorded, started: 'Sat Nov 28 11:00:00 2026' }],
    ]);
    assert.equal(sameProcess(reused, recorded), false);
    assert.equal(sameProcess(new Map([[101, recorded]]), recorded), true);
  });
});

describe('stand records', () => {
  const record = { worktree: WT, pids: { parent: 100 } };

  it('reads a stand as alive while its parent runs electron-vite from its worktree', () => {
    const table = new Map([
      proc(
        100,
        1,
        `node ${WT}/node_modules/electron-vite/bin/electron-vite.js dev`,
      ),
    ]);
    assert.equal(isStandAlive(record, table), true);
  });

  it('reads a reused pid or a gone parent as dead', () => {
    assert.equal(
      isStandAlive(record, new Map([proc(100, 1, 'node other.js')])),
      false,
    );
    assert.equal(
      isStandAlive(
        record,
        new Map([
          proc(
            100,
            1,
            'node /other/node_modules/electron-vite/bin/electron-vite.js dev',
          ),
        ]),
      ),
      false,
    );
    assert.equal(isStandAlive(record, new Map()), false);
  });
});

describe('seed list', () => {
  it('splits rows the seeder writes from the live scenarios boot starts', () => {
    assert.deepEqual(splitSeedList(undefined), {
      rows: '',
      live: false,
      terminals: false,
      subagents: false,
      team: false,
      managerTurns: false,
    });
    assert.deepEqual(splitSeedList('fixtures'), {
      rows: '',
      live: false,
      terminals: false,
      subagents: false,
      team: false,
      managerTurns: false,
    });
    assert.deepEqual(splitSeedList(' working-threads , long-transcript '), {
      rows: 'long-transcript',
      live: true,
      terminals: false,
      subagents: false,
      team: false,
      managerTurns: false,
    });
    assert.deepEqual(splitSeedList('all'), {
      rows: 'all',
      live: true,
      terminals: false,
      subagents: false,
      team: false,
      managerTurns: false,
    });
    assert.deepEqual(splitSeedList('command-center,working-terminals'), {
      rows: 'command-center',
      live: false,
      terminals: true,
      subagents: false,
      team: false,
      managerTurns: false,
    });
    assert.deepEqual(splitSeedList('command-center,working-subagents'), {
      rows: 'command-center',
      live: false,
      terminals: false,
      subagents: true,
      team: false,
      managerTurns: false,
    });
    assert.deepEqual(splitSeedList('command-center,working-team'), {
      rows: 'command-center',
      live: false,
      terminals: false,
      subagents: false,
      team: true,
      managerTurns: false,
    });
    assert.deepEqual(splitSeedList('manager-starts-asking'), {
      rows: 'manager-starts-asking',
      live: false,
      terminals: false,
      subagents: false,
      team: false,
      managerTurns: true,
    });
  });
});

describe('resolveWorktree on a real repository', () => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'stand lib ')));
  const main = join(root, 'main checkout');
  const linked = join(root, 'linked worktree');
  const git = (cwd, ...args) =>
    execFileSync('git', ['-C', cwd, ...args], { stdio: 'ignore' });
  execFileSync('git', ['init', '-q', main]);
  git(
    main,
    '-c',
    'user.name=t',
    '-c',
    'user.email=t@t',
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    'init',
  );
  git(main, 'worktree', 'add', '-q', '--detach', linked);
  after(() => rmSync(root, { recursive: true, force: true }));

  it('accepts a linked worktree whose path has spaces', () => {
    assert.equal(resolveWorktree(linked), linked);
  });

  it('refuses the main checkout and a folder inside the worktree', () => {
    assert.throws(() => resolveWorktree(main), /main checkout/);
    git(linked, 'status');
    assert.throws(() => resolveWorktree(join(linked, '.git')), /not/);
  });
});

describe('standSettings', () => {
  it('marks onboarding done, LAN off and the after-onboarding popups shown', () => {
    const written = standSettings({}, PROFILE);
    assert.equal(written.onboardingComplete, true);
    assert.equal(written.remoteAccessEnabled, false);
    assert.equal(written.featureGuideShown, true);
    assert.equal(written.mcpMigrationOffered, true);
  });

  it('pins every agent CLI to a stub in the profile by default', () => {
    assert.deepEqual(STAND_AGENT_KINDS, [
      'claude',
      'cursor-agent',
      'codex',
      'grok',
    ]);
    assert.deepEqual(standSettings({}, PROFILE).cliPaths, {
      claude: `${PROFILE}/stand-agents-off/claude`,
      'cursor-agent': `${PROFILE}/stand-agents-off/cursor-agent`,
      codex: `${PROFILE}/stand-agents-off/codex`,
      grok: `${PROFILE}/stand-agents-off/grok`,
    });
  });

  it('pins an agent CLI whatever else the settings hold, including a cliPaths that is not an object', () => {
    for (const cliPaths of [undefined, null, 'claude', ['claude']]) {
      assert.equal(
        standSettings({ cliPaths }, PROFILE).cliPaths.claude,
        standAgentsOffPath(PROFILE, 'claude'),
      );
    }
  });

  it('leaves a CLI the profile already pins, so a seed stub is not overwritten', () => {
    const written = standSettings(
      {
        cliPaths: { claude: `${PROFILE}/stand-cli/claude`, grok: '/opt/grok' },
      },
      PROFILE,
    );
    assert.deepEqual(written.cliPaths, {
      claude: `${PROFILE}/stand-cli/claude`,
      'cursor-agent': standAgentsOffPath(PROFILE, 'cursor-agent'),
      codex: standAgentsOffPath(PROFILE, 'codex'),
      grok: '/opt/grok',
    });
  });

  it('is the same on a second boot of the same profile', () => {
    const once = standSettings({}, PROFILE);
    assert.deepEqual(standSettings(once, PROFILE), once);
  });

  it('with realAgents pins nothing', () => {
    assert.deepEqual(standSettings({}, PROFILE, true).cliPaths, {});
  });

  it('with realAgents unpins only what an earlier boot of this profile pinned', () => {
    const written = standSettings(
      {
        cliPaths: {
          claude: standAgentsOffPath(PROFILE, 'claude'),
          'cursor-agent': `${PROFILE}/stand-cli/cursor-agent`,
          codex: standAgentsOffPath('/other/profile', 'codex'),
          other: standAgentsOffPath(PROFILE, 'other'),
        },
      },
      PROFILE,
      true,
    );
    assert.deepEqual(written.cliPaths, {
      'cursor-agent': `${PROFILE}/stand-cli/cursor-agent`,
      codex: standAgentsOffPath('/other/profile', 'codex'),
      other: standAgentsOffPath(PROFILE, 'other'),
    });
  });

  it('keeps every other key the profile already holds and overrides a popup it had pending', () => {
    const written = standSettings(
      {
        cliPaths: { claude: '/stand-cli/claude' },
        mcpMigrationOffered: false,
        featureGuideShown: false,
        mcpMigrationDismissed: ['url:https://example.invalid/mcp'],
      },
      PROFILE,
    );
    assert.equal(written.cliPaths.claude, '/stand-cli/claude');
    assert.deepEqual(written.mcpMigrationDismissed, [
      'url:https://example.invalid/mcp',
    ]);
    assert.equal(written.mcpMigrationOffered, true);
    assert.equal(written.featureGuideShown, true);
  });
});

describe('writeStandAgentsOff', () => {
  const profile = mkdtempSync(join(tmpdir(), 'stand agents off '));
  after(() => rmSync(profile, { recursive: true, force: true }));
  writeStandAgentsOff(profile);

  const run = (kind, ...args) => {
    try {
      return {
        status: 0,
        stdout: execFileSync(standAgentsOffPath(profile, kind), args, {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'pipe'],
        }),
        stderr: '',
      };
    } catch (error) {
      return {
        status: error.status,
        stdout: String(error.stdout),
        stderr: String(error.stderr),
      };
    }
  };

  it('writes one executable stub for every agent CLI the stand pins', () => {
    for (const kind of STAND_AGENT_KINDS) {
      assert.equal(
        readFileSync(standAgentsOffPath(profile, kind), 'utf8'),
        STAND_AGENTS_OFF_SCRIPT,
      );
      assert.notEqual(
        statSync(standAgentsOffPath(profile, kind)).mode & 0o111,
        0,
      );
    }
  });

  it('answers the version probe, so Settings reads the agent as installed', () => {
    for (const flag of ['--version', '-v', 'version']) {
      assert.deepEqual(run('claude', flag), {
        status: 0,
        stdout: '0.0.0-stand\n',
        stderr: '',
      });
    }
  });

  it('refuses every other call with the reason on stderr and exit 1', () => {
    for (const args of [
      ['-p', '--output-format', 'stream-json'],
      ['acp'],
      ['app-server'],
      ['agent', '--no-leader', 'stdio'],
      [],
    ]) {
      const result = run('codex', ...args);
      assert.equal(result.status, 1);
      assert.equal(result.stdout, '');
      assert.match(result.stderr, /real agents are off.*--real-agents/);
    }
  });
});

describe('writeStandProfileSettings', () => {
  const roots = [];
  const profile = () => {
    const dir = mkdtempSync(join(tmpdir(), 'stand profile '));
    roots.push(dir);
    return dir;
  };
  const settingsOf = (dir) =>
    JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8'));
  after(() => roots.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  it('writes the stand settings and the stubs they pin on a fresh profile', () => {
    const dir = profile();
    writeStandProfileSettings(dir);
    const written = settingsOf(dir);
    assert.equal(written.onboardingComplete, true);
    assert.deepEqual(
      written.cliPaths,
      Object.fromEntries(
        STAND_AGENT_KINDS.map((kind) => [kind, standAgentsOffPath(dir, kind)]),
      ),
    );
    for (const kind of STAND_AGENT_KINDS) {
      assert.equal(
        execFileSync(written.cliPaths[kind], ['--version'], {
          encoding: 'utf8',
        }),
        '0.0.0-stand\n',
      );
    }
  });

  it('keeps the profile keys and a seed stub, and writes the same file on a second boot', () => {
    const dir = profile();
    writeFileSync(
      join(dir, 'settings.json'),
      JSON.stringify({
        theme: 'light',
        cliPaths: { claude: join(dir, 'stand-cli', 'claude') },
      }),
    );
    writeStandProfileSettings(dir);
    const once = readFileSync(join(dir, 'settings.json'), 'utf8');
    assert.equal(settingsOf(dir).theme, 'light');
    assert.equal(
      settingsOf(dir).cliPaths.claude,
      join(dir, 'stand-cli', 'claude'),
    );
    assert.equal(settingsOf(dir).cliPaths.codex, standAgentsOffPath(dir, 'codex'));
    writeStandProfileSettings(dir);
    assert.equal(readFileSync(join(dir, 'settings.json'), 'utf8'), once);
  });

  it('starts from empty settings when the file cannot be read', () => {
    const dir = profile();
    writeFileSync(join(dir, 'settings.json'), '{ not json');
    writeStandProfileSettings(dir);
    assert.equal(settingsOf(dir).cliPaths.claude, standAgentsOffPath(dir, 'claude'));
  });

  it('with realAgents pins nothing and writes no stub', () => {
    const dir = profile();
    writeStandProfileSettings(dir, true);
    assert.deepEqual(settingsOf(dir).cliPaths, {});
    assert.equal(settingsOf(dir).onboardingComplete, true);
    assert.equal(existsSync(join(dir, STAND_AGENTS_OFF_DIR)), false);
  });

  it('with realAgents unpins what an earlier boot of the same profile pinned', () => {
    const dir = profile();
    writeStandProfileSettings(dir);
    writeStandProfileSettings(dir, true);
    assert.deepEqual(settingsOf(dir).cliPaths, {});
  });
});

describe('assertWorkingAgentRunnable', () => {
  it('refuses an agent the stand pinned to its stub and says how to allow it', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stand profile '));
    after(() => rmSync(dir, { recursive: true, force: true }));
    writeStandProfileSettings(dir);
    for (const kind of STAND_AGENT_KINDS) {
      assert.throws(
        () => assertWorkingAgentRunnable(dir, kind),
        new RegExp(`working-threads.*${kind}.*--real-agents`),
      );
    }
  });

  it('accepts every agent once --real-agents unpinned them', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stand profile '));
    after(() => rmSync(dir, { recursive: true, force: true }));
    writeStandProfileSettings(dir, true);
    for (const kind of STAND_AGENT_KINDS) {
      assert.doesNotThrow(() => assertWorkingAgentRunnable(dir, kind));
    }
  });

  it('accepts an agent a seed stubbed or the user pinned, and still refuses the others', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stand profile '));
    after(() => rmSync(dir, { recursive: true, force: true }));
    writeFileSync(
      join(dir, 'settings.json'),
      JSON.stringify({
        cliPaths: { claude: join(dir, 'stand-cli', 'claude'), codex: '/opt/codex' },
      }),
    );
    writeStandProfileSettings(dir);
    assert.doesNotThrow(() => assertWorkingAgentRunnable(dir, 'claude'));
    assert.doesNotThrow(() => assertWorkingAgentRunnable(dir, 'codex'));
    assert.throws(() => assertWorkingAgentRunnable(dir, 'grok'), /--real-agents/);
  });

  it('accepts an agent of a profile with no settings at all', () => {
    const dir = mkdtempSync(join(tmpdir(), 'stand profile '));
    after(() => rmSync(dir, { recursive: true, force: true }));
    assert.doesNotThrow(() => assertWorkingAgentRunnable(dir, 'claude'));
  });
});

describe('STAND_RENDERER_SETTLE', () => {
  const run = async (stored) => {
    const patches = [];
    let reloads = 0;
    const window = {
      geniro: stored && {
        getSettings: async () => stored,
        patchSettings: async (patch) => patches.push(patch),
      },
    };
    const location = { reload: () => (reloads += 1) };
    const answer = await new Function(
      'window',
      'location',
      `return ${STAND_RENDERER_SETTLE}`,
    )(window, location);
    return { answer, patches, reloads };
  };

  it('marks the practice offer shown without restating the rest of the record', async () => {
    const result = await run({
      onboardingComplete: true,
      practice: { offerShown: false },
    });
    assert.deepEqual(result, {
      answer: 'reloaded',
      patches: [{ onboardingComplete: true, practice: { offerShown: true } }],
      reloads: 1,
    });
  });

  it('turns onboarding off when the app still has it on', async () => {
    const result = await run({
      onboardingComplete: false,
      practice: { offerShown: true },
    });
    assert.equal(result.answer, 'reloaded');
    assert.equal(result.patches[0].onboardingComplete, true);
  });

  it('writes nothing once both are settled', async () => {
    const result = await run({
      onboardingComplete: true,
      practice: { offerShown: true },
    });
    assert.deepEqual(result, { answer: 'done', patches: [], reloads: 0 });
  });

  it('waits for the preload bridge', async () => {
    assert.equal((await run(undefined)).answer, 'not-ready');
  });
});

describe('standUiEnv', () => {
  const stand = { profile: '/tmp/geniro-stands/wt-slot0', daemonPort: 47625 };

  it('runs headless unless the boot asks for a window', () => {
    assert.equal(
      standUiEnv({}, { ...stand, headless: true }).GENIRO_UI_HEADLESS,
      '1',
    );
    assert.equal(
      'GENIRO_UI_HEADLESS' in
        standUiEnv({ GENIRO_UI_HEADLESS: '1' }, { ...stand, headless: false }),
      false,
    );
  });

  it('points the app and the daemon at the stand profile and port', () => {
    const env = standUiEnv({ PATH: '/usr/bin' }, { ...stand, headless: true });
    assert.equal(env.PATH, '/usr/bin');
    assert.equal(env.GENIRO_UI_USER_DATA, stand.profile);
    assert.equal(env.GENIRO_USER_DATA, stand.profile);
    assert.equal(env.GENIRO_PORT, '47625');
  });

  it('runs every process under a home of the stand with the claude account connectors off', () => {
    const env = standUiEnv(
      {
        HOME: '/Users/dev',
        ENABLE_CLAUDEAI_MCP_SERVERS: 'true',
        XDG_CONFIG_HOME: '/Users/dev/.config',
      },
      { ...stand, headless: true },
    );
    assert.equal(env.HOME, standHomeDir(stand.profile));
    assert.notEqual(env.HOME, '/Users/dev');
    assert.equal(env.ENABLE_CLAUDEAI_MCP_SERVERS, 'false');
    assert.equal('XDG_CONFIG_HOME' in env, false);
  });

  it('marks the daemon as a stand, so it starts nothing by itself', () => {
    assert.equal(
      standUiEnv({}, { ...stand, headless: false }).GENIRO_STAND,
      '1',
    );
  });

  it('runs the daemon as a real profile without stand mode, even when the shell sets it', () => {
    const env = standUiEnv(
      { GENIRO_STAND: '1', PATH: '/usr/bin' },
      { ...stand, headless: true, standMode: false },
    );
    assert.equal('GENIRO_STAND' in env, false);
    assert.equal(env.GENIRO_USER_DATA, stand.profile);
    assert.equal(env.PATH, '/usr/bin');
  });
});

describe('the stand home', () => {
  const roots = [];
  const scratch = () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'stand home ')));
    roots.push(dir);
    return dir;
  };
  const macHome = () => {
    const realHome = scratch();
    mkdirSync(join(realHome, 'Library', 'Keychains'), { recursive: true });
    mkdirSync(join(realHome, '.codex'), { recursive: true });
    writeFileSync(join(realHome, '.codex', 'auth.json'), '{"real":true}');
    return realHome;
  };
  const settingsOf = (home) =>
    JSON.parse(readFileSync(join(home, '.claude', 'settings.json'), 'utf8'));
  after(() =>
    roots.forEach((dir) => {
      chmodSync(dir, 0o700);
      rmSync(dir, { recursive: true, force: true });
    }),
  );

  describe('prepareStandHome', () => {
    it('denies the servers a claude login brings, in a home of its own', () => {
      const profile = scratch();
      const home = prepareStandHome(profile);
      assert.equal(home, standHomeDir(profile));
      assert.deepEqual(settingsOf(home), {
        deniedMcpServers: [
          { serverName: 'claude-artifacts' },
          { serverName: 'claude-in-chrome' },
        ],
      });
    });

    it('keeps the settings the stand already holds, and adds its denials once', () => {
      const profile = scratch();
      const home = standHomeDir(profile);
      mkdirSync(join(home, '.claude'), { recursive: true });
      writeFileSync(
        join(home, '.claude', 'settings.json'),
        JSON.stringify({
          env: { A: '1' },
          permissions: { deny: ['Bash'] },
          deniedMcpServers: [
            { serverName: 'own' },
            { serverName: 'claude-artifacts' },
          ],
        }),
      );
      prepareStandHome(profile);
      const once = settingsOf(home);
      assert.deepEqual(once, {
        env: { A: '1' },
        permissions: { deny: ['Bash'] },
        deniedMcpServers: [
          { serverName: 'own' },
          { serverName: 'claude-artifacts' },
          { serverName: 'claude-in-chrome' },
        ],
      });
      prepareStandHome(profile);
      assert.deepEqual(settingsOf(home), once);
    });

    it('refuses settings that are not a JSON object and leaves them as they are', () => {
      for (const content of ['not json', '[]', 'null']) {
        const profile = scratch();
        const path = join(standHomeDir(profile), '.claude', 'settings.json');
        mkdirSync(join(standHomeDir(profile), '.claude'), { recursive: true });
        writeFileSync(path, content);
        assert.throws(() => prepareStandHome(profile), /not a JSON object/);
        assert.equal(readFileSync(path, 'utf8'), content);
      }
    });

    it('links nothing in, and takes out the links an earlier boot left', () => {
      const profile = scratch();
      const realHome = macHome();
      linkStandLogins(profile, { realHome });
      prepareStandHome(profile);
      assert.equal(
        existsSync(join(standHomeDir(profile), 'Library', 'Keychains')),
        false,
      );
      assert.equal(
        existsSync(join(standHomeDir(profile), '.codex', 'auth.json')),
        false,
      );
      assert.equal(existsSync(join(realHome, 'Library', 'Keychains')), true);
    });
  });

  describe('prepareStandKeychain', () => {
    it('takes the keychain of the stand away before the real one is linked, and no other', () => {
      const profile = scratch();
      const folder = join(standHomeDir(profile), 'Library', 'Keychains');
      mkdirSync(folder, { recursive: true });
      prepareStandKeychain(profile, true);
      assert.equal(existsSync(folder), true);
      writeFileSync(join(folder, 'stand.keychain-db'), '');
      prepareStandKeychain(profile, true);
      assert.equal(existsSync(folder), false);
    });
  });

  describe('linkStandLogins', () => {
    it('links the logins in, and removeStandLogins takes them out again', () => {
      const profile = scratch();
      const realHome = macHome();
      const home = standHomeDir(profile);
      assert.equal(linkStandLogins(profile, { realHome }).length, 2);
      assert.equal(
        lstatSync(join(home, 'Library', 'Keychains')).isSymbolicLink(),
        true,
      );
      assert.equal(
        lstatSync(join(home, '.codex', 'auth.json')).isSymbolicLink(),
        true,
      );
      removeStandLogins(profile);
      assert.equal(existsSync(join(home, 'Library', 'Keychains')), false);
      assert.equal(existsSync(join(home, '.codex', 'auth.json')), false);
      assert.equal(existsSync(join(realHome, 'Library', 'Keychains')), true);
      assert.equal(
        readFileSync(join(realHome, '.codex', 'auth.json'), 'utf8'),
        '{"real":true}',
      );
    });

    it('is idempotent, and leaves a login the stand holds itself', () => {
      const profile = scratch();
      const realHome = macHome();
      const home = standHomeDir(profile);
      mkdirSync(join(home, '.codex'), { recursive: true });
      writeFileSync(join(home, '.codex', 'auth.json'), '{"own":true}');
      assert.deepEqual(linkStandLogins(profile, { realHome }), [
        join(home, 'Library', 'Keychains'),
      ]);
      assert.deepEqual(linkStandLogins(profile, { realHome }), []);
      removeStandLogins(profile);
      assert.equal(existsSync(join(home, 'Library', 'Keychains')), false);
      assert.equal(
        readFileSync(join(home, '.codex', 'auth.json'), 'utf8'),
        '{"own":true}',
      );
      assert.equal(
        readFileSync(join(realHome, '.codex', 'auth.json'), 'utf8'),
        '{"real":true}',
      );
    });

    it('takes the links it made back out when a later link cannot be made', () => {
      const profile = scratch();
      const home = standHomeDir(profile);
      mkdirSync(join(home, '.codex'), { recursive: true });
      chmodSync(join(home, '.codex'), 0o500);
      try {
        assert.throws(
          () => linkStandLogins(profile, { realHome: macHome() }),
          /EACCES|EPERM/,
        );
      } finally {
        chmodSync(join(home, '.codex'), 0o700);
      }
      assert.throws(
        () => lstatSync(join(home, 'Library', 'Keychains')),
        /ENOENT/,
      );
    });

    it('skips a login the Mac does not have', () => {
      const profile = scratch();
      assert.deepEqual(linkStandLogins(profile, { realHome: scratch() }), []);
      assert.equal(existsSync(join(standHomeDir(profile), 'Library')), false);
    });

    it('says so when a link cannot be removed', () => {
      const profile = scratch();
      linkStandLogins(profile, { realHome: macHome() });
      const folder = join(standHomeDir(profile), '.codex');
      chmodSync(folder, 0o500);
      try {
        assert.throws(() => removeStandLogins(profile), /EACCES|EPERM/);
      } finally {
        chmodSync(folder, 0o700);
      }
    });
  });

  describe('the profiles a boot remembered', () => {
    it('are found by standProfilesOf until they are forgotten, wherever the profile lives', () => {
      const worktree = join(scratch(), 'wt');
      const custom = join(scratch(), 'custom profile');
      const other = join(scratch(), 'other profile');
      try {
        rememberLoginProfile(worktree, custom);
        rememberLoginProfile(worktree, custom);
        rememberLoginProfile(worktree, other);
        assert.deepEqual(standProfilesOf(worktree, null).sort(), [custom, other].sort());
        forgetLoginProfiles(worktree, [custom]);
        assert.deepEqual(standProfilesOf(worktree, null), [other]);
        forgetLoginProfiles(worktree, [other]);
        assert.deepEqual(standProfilesOf(worktree, null), []);
      } finally {
        forgetLoginProfiles(worktree, [custom, other]);
      }
    });

    it('never name a real Geniro profile', () => {
      const worktree = join(scratch(), 'wt');
      const real = join(homedir(), 'Library', 'Application Support', 'Geniro');
      try {
        rememberLoginProfile(worktree, real);
        assert.deepEqual(standProfilesOf(worktree, null), []);
      } finally {
        forgetLoginProfiles(worktree, [real]);
      }
    });
  });

  describe('standProfilesOf', () => {
    it('names the recorded profile and the default profile of every slot of the worktree', () => {
      const worktree = join(scratch(), 'wt');
      const key = worktreeKey(worktree);
      const made = [0, 3].map((slot) =>
        join(STANDS_ROOT, `${key}-slot${slot}`),
      );
      const other = join(
        STANDS_ROOT,
        `${worktreeKey(join(scratch(), 'other'))}-slot0`,
      );
      [...made, other].forEach((dir) => mkdirSync(dir, { recursive: true }));
      try {
        assert.deepEqual(
          standProfilesOf(worktree, { profile: '/custom/profile' }).sort(),
          ['/custom/profile', ...made].sort(),
        );
        assert.deepEqual(standProfilesOf(worktree, null).sort(), made.sort());
      } finally {
        [...made, other].forEach((dir) =>
          rmSync(dir, { recursive: true, force: true }),
        );
      }
    });
  });
});

describe('scrubbedEnv', () => {
  const PROFILE_VARS = [
    'CLAUDE_CONFIG_DIR',
    'CODEX_HOME',
    'CODEX_SQLITE_HOME',
    'CURSOR_CONFIG_DIR',
    'CURSOR_DATA_DIR',
    'GROK_HOME',
  ];

  it('drops the CLI profile variables, keeps the rest and still applies extra', () => {
    const saved = Object.fromEntries(
      PROFILE_VARS.map((name) => [name, process.env[name]]),
    );
    try {
      for (const name of PROFILE_VARS) {
        process.env[name] = `/Users/dev/${name.toLowerCase()}`;
      }
      const env = scrubbedEnv({ STAND_EXTRA: '1' });
      for (const name of PROFILE_VARS) {
        assert.equal(env[name], undefined, name);
      }
      assert.equal(env.PATH, process.env.PATH);
      assert.equal(env.STAND_EXTRA, '1');
    } finally {
      for (const name of PROFILE_VARS) {
        if (saved[name] === undefined) {
          delete process.env[name];
        } else {
          process.env[name] = saved[name];
        }
      }
    }
  });
});

describe('withStandMode', () => {
  it('sets GENIRO_STAND in stand mode and drops it otherwise', () => {
    assert.equal(withStandMode({}, true).GENIRO_STAND, '1');
    assert.equal('GENIRO_STAND' in withStandMode({ GENIRO_STAND: '1' }, false), false);
  });

  it('leaves the base env untouched', () => {
    const base = { GENIRO_STAND: '1' };
    withStandMode(base, false);
    assert.equal(base.GENIRO_STAND, '1');
  });
});

describe('parseBootArgs', () => {
  it('keeps stand mode on by default', () => {
    const { values, positionals } = parseBootArgs([WT]);
    assert.deepEqual(positionals, [WT]);
    assert.equal(values['no-stand-mode'], false);
  });

  it('reads --no-stand-mode beside the other options', () => {
    const { values } = parseBootArgs([
      WT,
      '--no-stand-mode',
      '--slot',
      '3',
      '--fresh',
    ]);
    assert.equal(values['no-stand-mode'], true);
    assert.equal(values.slot, '3');
    assert.equal(values.fresh, true);
  });

  it('pins the agent CLIs unless --real-agents is given', () => {
    assert.equal(parseBootArgs([WT]).values['real-agents'], false);
    assert.equal(
      parseBootArgs([WT, '--real-agents', '--no-stand-mode']).values[
        'real-agents'
      ],
      true,
    );
  });

  it('refuses an unknown option', () => {
    assert.throws(() => parseBootArgs([WT, '--real-profile']));
  });
});

describe('click target', () => {
  const box = (left, top) => ({ left, top, width: 100, height: 20 });
  const overlay = { tagName: 'DIV', className: 'overlay sheet', closest: () => null };

  async function probe(found, hitAt, options) {
    const saved = {
      document: globalThis.document,
      requestAnimationFrame: globalThis.requestAnimationFrame,
      IntersectionObserver: globalThis.IntersectionObserver,
    };
    globalThis.__clickTargets = found;
    globalThis.requestAnimationFrame = (done) => setTimeout(done, 0);
    globalThis.document = { elementFromPoint: hitAt };
    globalThis.IntersectionObserver = class {
      constructor(seen) {
        this.seen = seen;
      }
      observe(el) {
        const r = el.getBoundingClientRect();
        const by = el.parentElement?.box ?? { left: 0, top: 0, width: 500, height: 500 };
        const left = Math.max(r.left, by.left);
        const top = Math.max(r.top, by.top);
        const width = Math.max(0, Math.min(r.left + r.width, by.left + by.width) - left);
        const height = Math.max(0, Math.min(r.top + r.height, by.top + by.height) - top);
        setTimeout(() => this.seen([{ intersectionRect: { left, top, width, height } }]), 0);
      }
      disconnect() {}
    };
    try {
      return await (0, eval)(
        clickTargetProbe('() => globalThis.__clickTargets', options),
      );
    } finally {
      Object.assign(globalThis, saved);
      delete globalThis.__clickTargets;
    }
  }

  const scroller = () => ({
    scrollLeft: 0,
    scrollTop: 0,
    parentElement: null,
    scrollTo({ left, top }) {
      this.scrollLeft = left;
      this.scrollTop = top;
    },
  });

  /** A button `at` pixels along a gallery that scrolling it into view brings to x 200. */
  const inGallery = (gallery, at, label) => {
    const el = {
      tagName: 'BUTTON',
      innerText: label,
      parentElement: gallery,
      contains: (other) => other === el,
      getAttribute: () => null,
      scrollIntoView: () => {
        gallery.scrollLeft = at - 200;
      },
      getBoundingClientRect: () => box(at - gallery.scrollLeft, 100),
    };
    return el;
  };

  /** What is drawn at a point: the first of `elements` whose box holds it, else the page. */
  const drawn =
    (...elements) =>
    (x, y) =>
      elements.find((el) => {
        const r = el.getBoundingClientRect();
        return x >= r.left && x <= r.left + r.width && y >= r.top && y <= r.top + r.height;
      }) ?? overlay;

  it('presses where the element settles, not where the scroll first left it', async () => {
    let reads = 0;
    const el = {
      tagName: 'BUTTON',
      innerText: 'Send',
      getAttribute: () => null,
      scrollIntoView: () => {},
      contains: (other) => other === el,
      getBoundingClientRect: () => box(0, reads++ < 2 ? 600 : 400),
    };

    assert.deepEqual(
      await probe([el], (_x, y) => (y >= 400 && y <= 420 ? el : overlay)),
      { x: 50, y: 410, tag: 'button', label: 'Send', match: 1, matches: 1 },
    );
  });

  it('names what covers an element that holds still under something', async () => {
    const el = {
      tagName: 'BUTTON',
      scrollIntoView: () => {},
      contains: () => false,
      getBoundingClientRect: () => box(0, 300),
    };

    assert.deepEqual(await probe([el], () => overlay), { covered: 'div.overlay' });
  });

  it('presses the match already on screen and leaves a gallery holding another one alone', async () => {
    const gallery = scroller();
    const far = inGallery(gallery, 900, 'Add');
    const near = inGallery(scroller(), 100, 'Add');

    const pressed = await probe([far, near], drawn(far, near));

    assert.deepEqual(
      { match: pressed.match, matches: pressed.matches, x: pressed.x },
      { match: 2, matches: 2, x: 150 },
    );
    assert.equal(gallery.scrollLeft, 0);
  });

  it('presses the part that shows of a match cut off by the edge or covered at its centre', async () => {
    const gallery = scroller();
    const cut = inGallery(gallery, 480, 'Add');
    const atEdge = await probe([cut], drawn(cut));
    assert.deepEqual([atEdge.x, atEdge.y], [490, 110]);

    const under = inGallery(gallery, 100, 'Add');
    const badge = { ...overlay, getBoundingClientRect: () => ({ ...box(120, 100), width: 60 }) };
    const beside = await probe([under], drawn(badge, under));
    assert.equal(drawn(badge, under)(beside.x, beside.y), under);
    assert.equal(gallery.scrollLeft, 0);
  });

  it('presses the strip a gallery leaves of the match peeking in at its edge', async () => {
    const gallery = { ...scroller(), box: { left: 0, top: 0, width: 206, height: 500 } };
    const peeking = inGallery(gallery, 200, 'Next');
    const pressed = await probe([peeking], (x, y) => (x < 206 ? drawn(peeking)(x, y) : overlay));
    assert.deepEqual([pressed.x, pressed.y], [203, 110]);
    assert.equal(gallery.scrollLeft, 0);
  });

  it('puts back what a covered match scrolled before it tries the next one', async () => {
    const first = scroller();
    const second = scroller();
    const covered = inGallery(first, 900, 'Add');
    const open = inGallery(second, 1400, 'Add');

    const pressed = await probe([covered, open], (x, y) =>
      drawn(open)(x, y),
    );

    assert.equal(pressed.match, 2);
    assert.equal(first.scrollLeft, 0);
    assert.equal(second.scrollLeft, 1200);
  });

  it('says how many matched and which was pressed, asking for --nth when several did', () => {
    const box = { tag: 'button', label: 'Add', x: 10, y: 20, match: 2, matches: 3 };
    assert.equal(
      clickLine(box, null),
      'clicked button "Add" at 10,20 (match 2 of 3); 3 elements matched: pass a narrower selector or --nth <1-3> to choose',
    );
    assert.equal(clickLine(box, 2), 'clicked button "Add" at 10,20 (match 2 of 3)');
  });

  it('presses the match --nth names, scrolling to it though an earlier one is on screen', async () => {
    const near = inGallery(scroller(), 100, 'Open');
    const far = inGallery(scroller(), 900, 'Open');

    const pressed = await probe([near, far], drawn(near, far), { nth: 2 });

    assert.deepEqual(
      { match: pressed.match, matches: pressed.matches, x: pressed.x },
      { match: 2, matches: 2, x: 250 },
    );
    assert.deepEqual(await probe([near], drawn(near), { nth: 3 }), {
      outOfRange: 1,
    });
  });
});
