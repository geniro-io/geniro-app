import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const SLOT_COUNT = 10;
export const KILL_CAP = 60;
export const STANDS_ROOT = join(tmpdir(), 'geniro-stands');

export function slotPorts(slot) {
  return { daemon: 47625 + 10 * slot, cdp: 9333 + 10 * slot };
}

/** The lowest slot whose ports are free and that `claim` could take (`slot-claim.mjs`). */
export function pickSlot(hasListener, claim = () => true) {
  for (let slot = 0; slot < SLOT_COUNT; slot++) {
    const ports = slotPorts(slot);
    if (
      !hasListener(ports.daemon) &&
      !hasListener(ports.cdp) &&
      claim(slot)
    ) {
      return slot;
    }
  }
  return null;
}

export function parseSlot(value) {
  if (value === undefined) {
    return undefined;
  }
  const slot = Number(value);
  if (!Number.isInteger(slot) || slot < 0 || slot >= SLOT_COUNT) {
    throw new Error(
      `--slot must be an integer 0-${SLOT_COUNT - 1}, got "${value}"`,
    );
  }
  return slot;
}

export function realProfileDirs(home = homedir()) {
  return [
    join(home, 'Library', 'Application Support', 'Geniro'),
    join(home, '.geniro'),
  ];
}

export function isRealProfile(dir, home = homedir()) {
  const target = resolve(dir);
  return realProfileDirs(home).some(
    (root) => target === root || target.startsWith(`${root}/`),
  );
}

/**
 * Refuses anything that is not a LINKED git worktree: the main checkout's
 * cwd list holds the user's own editors and shells, so a kill list built from
 * it is never safe.
 */
export function checkPathShape(path, home) {
  if (!path || !isAbsolute(path)) {
    return `worktree path must be absolute, got "${path ?? ''}"`;
  }
  const target = resolve(path);
  if (target === '/' || target === resolve(home)) {
    return `refusing "${target}": not a worktree`;
  }
  return null;
}

export function checkWorktreeFacts({
  path,
  home,
  toplevel,
  gitDir,
  commonDir,
}) {
  const shape = checkPathShape(path, home);
  if (shape) {
    return shape;
  }
  const target = resolve(path);
  if (toplevel === null) {
    return `"${target}" is not inside a git checkout`;
  }
  if (resolve(toplevel) !== target) {
    return `"${target}" is not a worktree root (its root is "${toplevel}")`;
  }
  if (resolve(target, gitDir) === resolve(target, commonDir)) {
    return `"${target}" is the main checkout, not a linked worktree`;
  }
  return null;
}

function git(cwd, args) {
  try {
    return execFileSync('git', ['-C', cwd, ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return null;
  }
}

export function resolveWorktree(path) {
  const shape = checkPathShape(path, homedir());
  if (shape) {
    throw new Error(shape);
  }
  const target = resolve(path);
  if (!existsSync(target)) {
    throw new Error(`"${target}" does not exist`);
  }
  const error = checkWorktreeFacts({
    path: target,
    home: homedir(),
    toplevel: git(target, ['rev-parse', '--show-toplevel']),
    gitDir: git(target, ['rev-parse', '--git-dir']) ?? '',
    commonDir: git(target, ['rev-parse', '--git-common-dir']) ?? '',
  });
  if (error) {
    throw new Error(error);
  }
  return target;
}

export function worktreeKey(worktree) {
  const name = basename(worktree)
    .replace(/[^A-Za-z0-9._-]/g, '-')
    .slice(0, 40);
  const hash = createHash('sha256').update(worktree).digest('hex').slice(0, 8);
  return `${name}-${hash}`;
}

export function standStatePath(worktree) {
  return join(STANDS_ROOT, `${worktreeKey(worktree)}.json`);
}

export function readStandState(worktree) {
  try {
    return JSON.parse(readFileSync(standStatePath(worktree), 'utf8'));
  } catch {
    return null;
  }
}

export function readAllStandStates() {
  try {
    return readdirSync(STANDS_ROOT)
      .filter((name) => name.endsWith('.json'))
      .map((name) => {
        try {
          return JSON.parse(readFileSync(join(STANDS_ROOT, name), 'utf8'));
        } catch {
          return null;
        }
      })
      .filter(Boolean);
  } catch {
    return [];
  }
}

/**
 * A recorded stand is alive while its parent pid is still the process the boot
 * started (its recorded start time), or, for a record without one, still runs
 * electron-vite from its worktree.
 */
export function isStandAlive(state, table) {
  const parent = table.get(state?.pids?.parent);
  if (parent === undefined) {
    return false;
  }
  if (state.pids.parentStarted) {
    return parent.started === state.pids.parentStarted;
  }
  return (
    parent.command.includes('electron-vite') &&
    parent.command.includes(state.worktree)
  );
}

export function defaultProfile(worktree, slot) {
  return join(STANDS_ROOT, `${worktreeKey(worktree)}-slot${slot}`);
}

export function isScratchProfile(profile) {
  return resolve(profile).startsWith(`${STANDS_ROOT}/`);
}

export const STAND_AGENT_KINDS = ['claude', 'cursor-agent', 'codex', 'grok'];

/** The profile folder of the agent CLIs a stand pins by default (`standAgentsOffPath`). */
export const STAND_AGENTS_OFF_DIR = 'stand-agents-off';

export function standAgentsOffPath(profile, kind) {
  return join(profile, STAND_AGENTS_OFF_DIR, kind);
}

/**
 * What a pinned agent CLI runs. It answers the desktop's `--version` probe, so
 * Settings → Agents reads Ready rather than Not installed beside an Install
 * button that runs the vendor's installer on the Mac, and it refuses every
 * other call with a message the chat shows, so no turn reaches a model.
 */
export const STAND_AGENTS_OFF_SCRIPT = `#!/bin/sh
case "$1" in
  --version|-v|version) echo "0.0.0-stand"; exit 0 ;;
esac
echo "Geniro stand: real agents are off. Boot the stand with --real-agents to run one." >&2
exit 1
`;

export function writeStandAgentsOff(profile) {
  mkdirSync(join(profile, STAND_AGENTS_OFF_DIR), { recursive: true });
  for (const kind of STAND_AGENT_KINDS) {
    const path = standAgentsOffPath(profile, kind);
    writeFileSync(path, STAND_AGENTS_OFF_SCRIPT);
    chmodSync(path, 0o755);
  }
}

/**
 * The profile's `cliPaths` for a boot. By default every agent CLI the profile
 * does not already pin (a seed's stub stays) is pinned to `standAgentsOffPath`,
 * so nothing a user presses on a stand can start a real agent. `realAgents`
 * unpins only what a previous boot pinned there and leaves the rest.
 */
function standCliPaths(current, profile, realAgents) {
  const paths =
    current !== null && typeof current === 'object' && !Array.isArray(current)
      ? { ...current }
      : {};
  for (const kind of STAND_AGENT_KINDS) {
    const off = standAgentsOffPath(profile, kind);
    if (realAgents && paths[kind] === off) {
      delete paths[kind];
    } else if (!realAgents && paths[kind] === undefined) {
      paths[kind] = off;
    }
  }
  return paths;
}

export function readProfileSettings(profile) {
  try {
    return JSON.parse(readFileSync(join(profile, 'settings.json'), 'utf8'));
  } catch {
    return {};
  }
}

/**
 * What a boot writes over the profile's `settings.json`: onboarding done, LAN
 * off unless `remoteAccess`, and the one-time popups after onboarding — the Geniro guide and the
 * offer to move the Mac's own CLI MCP servers, which lists their real names —
 * already shown, and no real agent CLI (`standCliPaths`) unless `realAgents`.
 */
export function standSettings(
  settings,
  profile,
  realAgents = false,
  remoteAccess = false,
) {
  return {
    ...settings,
    onboardingComplete: true,
    remoteAccessEnabled: remoteAccess,
    featureGuideShown: true,
    mcpMigrationOffered: true,
    cliPaths: standCliPaths(settings.cliPaths, profile, realAgents),
  };
}

/**
 * A boot's write to the profile: `standSettings` over its `settings.json`, and,
 * unless `realAgents`, the stubs those settings pin.
 */
export function writeStandProfileSettings(
  profile,
  realAgents = false,
  remoteAccess = false,
) {
  writeFileSync(
    join(profile, 'settings.json'),
    `${JSON.stringify(standSettings(readProfileSettings(profile), profile, realAgents, remoteAccess), null, 2)}\n`,
  );
  if (!realAgents) {
    writeStandAgentsOff(profile);
  }
}

const STAND_DENIED_CLAUDE_MCP_SERVERS = [
  'claude-artifacts',
  'claude-in-chrome',
];

const STAND_LOGIN_PATHS = [
  ['Library', 'Keychains'],
  ['.codex', 'auth.json'],
];

export const standHomeDir = (profile) => join(profile, 'home');

function lstatOrNull(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return null;
    }
    throw error;
  }
}

function readJsonObject(path) {
  let raw;
  try {
    raw = readFileSync(path, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') {
      return {};
    }
    throw error;
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(
      `${path} is not a JSON object: fix or remove it, or boot with --fresh`,
    );
  }
  return parsed;
}

/** The stand's claude settings with the servers a login brings denied, everything else as it was. */
export function standClaudeSettings(settings) {
  const denied = Array.isArray(settings.deniedMcpServers)
    ? settings.deniedMcpServers
    : [];
  const named = new Set(denied.map((entry) => entry?.serverName));
  return {
    ...settings,
    deniedMcpServers: [
      ...denied,
      ...STAND_DENIED_CLAUDE_MCP_SERVERS.filter((name) => !named.has(name)).map(
        (serverName) => ({ serverName }),
      ),
    ],
  };
}

/**
 * The home every process of a stand runs under, so the CLIs and the daemon read
 * the MCP servers of this folder and never the Mac's own. Claude's own
 * artifacts and browser servers come from the login, not from a config file,
 * so the folder's claude settings deny them (merged into what is already
 * there). A link a boot left behind is taken out; `linkStandLogins` adds them.
 */
export function prepareStandHome(profile) {
  const settingsPath = join(standHomeDir(profile), '.claude', 'settings.json');
  const settings = standClaudeSettings(readJsonObject(settingsPath));
  mkdirSync(dirname(settingsPath), { recursive: true });
  writeFileSync(settingsPath, `${JSON.stringify(settings, null, 2)}\n`);
  removeStandLogins(profile);
  return standHomeDir(profile);
}

/**
 * The logins the real CLIs need, linked into the stand's home from `realHome`:
 * the Keychain folder and codex's auth file. A login the stand already holds
 * itself is left as it is. A write a CLI makes through a link reaches the real
 * store, as it does under the real home: a refreshed token has to land there or
 * the Mac's own login would go stale. All or nothing: when one link fails the
 * ones made before it are taken out again. Returns the links made.
 */
export function linkStandLogins(profile, { realHome = homedir() } = {}) {
  const linked = [];
  try {
    for (const parts of STAND_LOGIN_PATHS) {
      const target = join(realHome, ...parts);
      const link = join(standHomeDir(profile), ...parts);
      if (existsSync(target) && lstatOrNull(link) === null) {
        mkdirSync(dirname(link), { recursive: true });
        symlinkSync(target, link);
        linked.push(link);
      }
    }
  } catch (error) {
    const stuck = [];
    for (const link of linked) {
      try {
        rmSync(link, { force: true });
      } catch {
        stuck.push(link);
      }
    }
    if (stuck.length > 0 && error instanceof Error) {
      error.message += ` (and ${stuck.join(', ')} could not be taken out again: stop.mjs removes them)`;
    }
    throw error;
  }
  return linked;
}

/** Takes the login links out of a stand's home; a login the stand holds itself is left. Throws when a link cannot be removed. */
export function removeStandLogins(profile) {
  for (const parts of STAND_LOGIN_PATHS) {
    const path = join(standHomeDir(profile), ...parts);
    if (lstatOrNull(path)?.isSymbolicLink()) {
      unlinkSync(path);
    }
  }
}

/**
 * A keychain of the stand's own, so what its Geniro keeps there (a machine's
 * key, an MCP server's) works, and macOS never puts "A keychain cannot be found"
 * on the screen. With the Mac's real one about to be linked it goes instead.
 */
export function prepareStandKeychain(profile, realAgents) {
  const home = standHomeDir(profile);
  const folder = join(home, 'Library', 'Keychains');
  // Under macOS's own name for it, login.keychain-db, it could not be unlocked again.
  const keychain = join(folder, 'stand.keychain-db');
  const preferences = join(home, 'Library', 'Preferences');
  if (realAgents) {
    if (existsSync(keychain)) {
      rmSync(folder, { recursive: true, force: true });
      rmSync(join(preferences, 'com.apple.security.plist'), { force: true });
    }
    return;
  }
  // The boot's own tests run on Linux too, where there is no Keychain.
  if (process.platform !== 'darwin') {
    return;
  }
  const security = (...args) =>
    execFileSync('/usr/bin/security', [...args, keychain], {
      env: { ...process.env, HOME: home },
      stdio: 'ignore',
      timeout: 10_000,
    });
  if (!existsSync(keychain)) {
    mkdirSync(folder, { recursive: true });
    mkdirSync(preferences, { recursive: true });
    security('create-keychain', '-p', 'stand');
    security('default-keychain', '-d', 'user', '-s');
  }
  security('unlock-keychain', '-p', 'stand');
  security('set-keychain-settings');
}

const loginProfilesPath = (worktree) =>
  join(STANDS_ROOT, `${worktreeKey(worktree)}.logins`);

function readLoginProfiles(worktree) {
  try {
    const parsed = JSON.parse(readFileSync(loginProfilesPath(worktree), 'utf8'));
    return Array.isArray(parsed)
      ? parsed.filter((entry) => typeof entry === 'string')
      : [];
  } catch {
    return [];
  }
}

/** Written before a boot links any login, so `stop.mjs` finds a `--profile` that never got a start record. */
export function rememberLoginProfile(worktree, profile) {
  const known = readLoginProfiles(worktree);
  const path = resolve(profile);
  if (!known.includes(path)) {
    mkdirSync(STANDS_ROOT, { recursive: true });
    writeFileSync(
      loginProfilesPath(worktree),
      `${JSON.stringify([...known, path])}\n`,
    );
  }
}

/** Drops profiles whose links are gone from what `rememberLoginProfile` wrote. */
export function forgetLoginProfiles(worktree, profiles) {
  const left = readLoginProfiles(worktree).filter(
    (path) => !profiles.includes(path),
  );
  if (left.length === 0) {
    rmSync(loginProfilesPath(worktree), { force: true });
  } else {
    writeFileSync(loginProfilesPath(worktree), `${JSON.stringify(left)}\n`);
  }
}

export function profilesOfOtherStands(
  worktree,
  table,
  states = readAllStandStates(),
) {
  return new Set(
    states
      .filter(
        (state) => state.worktree !== worktree && isStandAlive(state, table),
      )
      .map((state) => state.profile),
  );
}

export function standProfilesToStop(worktree, state) {
  return [
    ...new Set([
      ...Array.from({ length: SLOT_COUNT }, (_, slot) =>
        defaultProfile(worktree, slot),
      ),
      ...standProfilesOf(worktree, state),
    ]),
  ];
}

/** Every profile of a worktree that may hold login links: the one a record names, the default one of each slot and every one a boot remembered. */
export function standProfilesOf(worktree, state) {
  const prefix = `${worktreeKey(worktree)}-slot`;
  let named = [];
  try {
    named = readdirSync(STANDS_ROOT)
      .filter((name) => name.startsWith(prefix))
      .map((name) => join(STANDS_ROOT, name));
  } catch {
    // no stands folder yet
  }
  return [
    ...new Set([
      ...(state?.profile ? [state.profile] : []),
      ...named,
      ...readLoginProfiles(worktree),
    ]),
  ].filter((profile) => !isRealProfile(profile));
}

/**
 * `working-threads` starts real turns on `agentKind`, which a stand cannot run
 * while its profile pins that CLI to `standAgentsOffPath` (a seed's stub, as
 * `all` writes for claude, is not pinned there): refused before the stand starts.
 */
export function assertWorkingAgentRunnable(profile, agentKind) {
  if (
    readProfileSettings(profile).cliPaths?.[agentKind] ===
    standAgentsOffPath(profile, agentKind)
  ) {
    throw new Error(
      `--seed ${LIVE_SCENARIO} starts real ${agentKind} turns on your own account, and this stand pins ${agentKind} to a stub that refuses them: add --real-agents`,
    );
  }
}

/**
 * Run in the stand's renderer until it answers `done`. The practice offer goes
 * through the app's own deep patch: `practice` is read as one strict object,
 * so a partial one written into `settings.json` is dropped whole.
 */
export const STAND_RENDERER_SETTLE = `(async () => {
  if (!window.geniro?.getSettings) return 'not-ready';
  const settings = await window.geniro.getSettings();
  if (settings.onboardingComplete && settings.practice.offerShown) return 'done';
  await window.geniro.patchSettings({
    onboardingComplete: true,
    practice: { offerShown: true },
  });
  location.reload();
  return 'reloaded';
})()`;

export function parseBootArgs(args) {
  return parseArgs({
    args,
    allowPositionals: true,
    options: {
      slot: { type: 'string' },
      profile: { type: 'string' },
      fresh: { type: 'boolean', default: false },
      seed: { type: 'string' },
      timeout: { type: 'string', default: '300' },
      'no-build': { type: 'boolean', default: false },
      'no-stand-mode': { type: 'boolean', default: false },
      'real-agents': { type: 'boolean', default: false },
      built: { type: 'boolean', default: false },
      app: { type: 'string' },
      'remote-access': { type: 'boolean', default: false },
      headed: { type: 'boolean', default: false },
      'working-agent': { type: 'string', default: 'claude' },
      help: { type: 'boolean' },
    },
  });
}

export function stripAnsi(text) {
  return text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '');
}

export function parseViteUrl(log) {
  const match = stripAnsi(log).match(
    /Local:\s+(http:\/\/(?:localhost|127\.0\.0\.1):\d+\/?)/,
  );
  return match ? match[1] : null;
}

/**
 * `execFileSync` for the ps and lsof a sweep reads with. A second Ctrl+C reaches
 * them too, so one killed by a signal is run again.
 */
export function runProbe(command, args, options) {
  for (let attempt = 1; ; attempt++) {
    try {
      return execFileSync(command, args, options);
    } catch (error) {
      if (!error.signal || attempt === 5) {
        throw error;
      }
    }
  }
}

export function listenerPids(port) {
  try {
    return runProbe(
      'lsof',
      ['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN'],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      },
    )
      .split('\n')
      .filter(Boolean)
      .map(Number);
  } catch {
    return [];
  }
}

export const hasListener = (port) => listenerPids(port).length > 0;

const PS_LINE =
  /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s+(\w{3}\s+\w{3}\s+\d+\s+[\d:]+\s+\d{4})\s(.*)$/;

export function parsePsTable(text) {
  const table = new Map();
  for (const line of text.split('\n')) {
    const match = line.match(PS_LINE);
    if (match) {
      const [, pid, ppid, pgid, uid, started, command] = match;
      table.set(Number(pid), {
        pid: Number(pid),
        ppid: Number(ppid),
        pgid: Number(pgid),
        uid: Number(uid),
        started,
        command: command.trim(),
      });
    }
  }
  return table;
}

export function readProcessTable() {
  return parsePsTable(
    runProbe(
      'ps',
      ['-axww', '-o', 'pid=,ppid=,pgid=,uid=,lstart=,command='],
      {
        encoding: 'utf8',
        env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
        maxBuffer: 64 * 1024 * 1024,
      },
    ),
  );
}

export function readEnvironments() {
  let text = '';
  try {
    text = runProbe('ps', ['axeww', '-o', 'pid=,command='], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (error) {
    text = error.stdout ?? '';
  }
  return new Map(
    text.split('\n').flatMap((line) => {
      const match = line.match(/^\s*(\d+)\s(.*)$/);
      return match ? [[Number(match[1]), match[2]]] : [];
    }),
  );
}

const namesEntry = (text, entry) =>
  `${text} `.includes(` ${entry} `);

export function standOwnedPids(
  table,
  environments,
  { profiles = [], launchIds = [] },
) {
  const entries = [
    ...profiles.flatMap((profile) => [
      `HOME=${standHomeDir(profile)}`,
      `GENIRO_USER_DATA=${profile}`,
      `GENIRO_UI_USER_DATA=${profile}`,
    ]),
    ...launchIds.map((id) => `${STAND_LAUNCH_ENV}=${id}`),
  ];
  return [...table.values()]
    .filter((proc) => {
      const environment = environments.get(proc.pid) ?? '';
      return (
        entries.some((entry) => namesEntry(environment, entry)) ||
        (proc.ppid === 1 &&
          profiles.some((profile) =>
            proc.command.includes(join(profile, 'geniro.db')),
          ))
      );
    })
    .map((proc) => proc.pid);
}

export function parseLsofCwd(text, worktree) {
  const pids = new Set();
  let pid = null;
  for (const line of text.split('\n')) {
    if (line.startsWith('p')) {
      pid = Number(line.slice(1));
    } else if (line.startsWith('n') && pid !== null) {
      const dir = line.slice(1).replace(/ \(deleted\)$/, '');
      if (dir === worktree || dir.startsWith(`${worktree}/`)) {
        pids.add(pid);
      }
    }
  }
  return [...pids];
}

export function cwdPids(worktree) {
  let text = '';
  try {
    text = execFileSync(
      'lsof',
      ['-a', '-d', 'cwd', '-u', String(process.getuid()), '-Fpn'],
      {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        maxBuffer: 64 * 1024 * 1024,
      },
    );
  } catch (error) {
    text = error.stdout ?? '';
  }
  return parseLsofCwd(text, worktree);
}

export function descendantsOf(table, roots) {
  const children = new Map();
  for (const proc of table.values()) {
    if (!children.has(proc.ppid)) {
      children.set(proc.ppid, []);
    }
    children.get(proc.ppid).push(proc.pid);
  }
  const seen = new Set();
  const queue = [...roots];
  while (queue.length > 0) {
    const pid = queue.shift();
    if (seen.has(pid) || !table.has(pid)) {
      continue;
    }
    seen.add(pid);
    queue.push(...(children.get(pid) ?? []));
  }
  return seen;
}

export function ancestorsOf(table, pid) {
  const chain = new Set();
  let current = pid;
  while (current > 0 && !chain.has(current)) {
    chain.add(current);
    current = table.get(current)?.ppid ?? 0;
  }
  return chain;
}

/**
 * The caller's own processes, never to be signalled: its ancestors and the
 * rest of its pipeline, which shares its process group (the ps and lsof it
 * runs included). A detached child it spawned leads a group of its own.
 */
export function callerProcesses(table, pid) {
  const keep = ancestorsOf(table, pid);
  const pgid = table.get(pid)?.pgid;
  if (pgid !== undefined) {
    for (const proc of table.values()) {
      if (proc.pgid === pgid) {
        keep.add(proc.pid);
      }
    }
  }
  return keep;
}

const PROTECTED_PATH =
  /^(\/Applications\/|\/System\/|\/usr\/libexec\/|\/Library\/Apple\/)/;
const PROTECTED_PROGRAM =
  /(^|\/)(claude|cursor-agent|grok|codex|colima|lima|limactl|docker|qemu-system-[\w-]+|com\.docker\.[\w.-]+)( |$)|\/claude\/versions\/|\/claude-code\/|\/@openai\/codex\/|\/cursor-agent\/|Geniro\.app\/|\/\.colima\/|\/\.lima\//;

/**
 * `bundle` is the app bundle a stand launched itself (`boot.mjs --app`): its own
 * processes are not taken for an installed Geniro.app; every other rule holds.
 */
export function protectedReason(proc, { uid, keep, bundle }) {
  if (proc.pid <= 1) {
    return 'system process';
  }
  if (keep.has(proc.pid)) {
    return 'the caller: this script, its pipeline or an ancestor';
  }
  if (proc.uid !== uid) {
    return 'owned by another user';
  }
  const ours = Boolean(bundle) && proc.command.startsWith(`${bundle}/`);
  if (!ours && PROTECTED_PATH.test(proc.command)) {
    return 'system or installed application';
  }
  if (!ours && PROTECTED_PROGRAM.test(proc.command)) {
    return 'agent CLI, Geniro.app or container runtime';
  }
  return null;
}

function protectedAncestor(table, pid, options) {
  const seen = new Set();
  let current = table.get(pid)?.ppid ?? 0;
  while (current > 1 && !seen.has(current) && table.has(current)) {
    seen.add(current);
    const reason = protectedReason(table.get(current), options);
    if (reason) {
      return `under a protected process (${current}: ${reason})`;
    }
    current = table.get(current).ppid;
  }
  return null;
}

/**
 * Splits the candidates and their descendants into the ones to signal and
 * the ones kept, with the reason each was kept. The walk never passes a kept
 * process, so an agent CLI's shells and servers stay with it; a candidate
 * found by its cwd is kept too when any ancestor is protected, unless the
 * caller vouches for the roots (it spawned them itself).
 */
export function buildKillList(
  table,
  candidates,
  { uid, keep, trustRoots = false, bundle },
) {
  const options = { uid, keep, bundle };
  const kill = [];
  const kept = [];
  const seen = new Set();
  const queue = candidates.filter((pid) => table.has(pid));
  const roots = new Set(queue);
  const children = new Map();
  for (const proc of table.values()) {
    if (!children.has(proc.ppid)) {
      children.set(proc.ppid, []);
    }
    children.get(proc.ppid).push(proc.pid);
  }
  while (queue.length > 0) {
    const pid = queue.shift();
    if (seen.has(pid)) {
      continue;
    }
    seen.add(pid);
    const proc = table.get(pid);
    const reason =
      protectedReason(proc, options) ??
      (roots.has(pid) && !trustRoots
        ? protectedAncestor(table, pid, options)
        : null);
    if (reason) {
      kept.push({ ...proc, reason });
      continue;
    }
    kill.push(proc);
    queue.push(...(children.get(pid) ?? []));
  }
  const byPid = (x, y) => x.pid - y.pid;
  return {
    kill: kill.sort(byPid),
    kept: kept.sort(byPid),
    overCap: kill.length > KILL_CAP,
  };
}

export function assertUnderKillCap({ kill, overCap }) {
  if (overCap) {
    throw new Error(
      `refusing: ${kill.length} processes is over the cap; the filter is wrong, nothing was signalled`,
    );
  }
}

/** The CDP port's listener to ask for `Browser.close`: one on the kill list, never whatever else holds the port. */
export function cdpListenerToClose(listeners, kill) {
  return listeners.find((pid) => kill.some((proc) => proc.pid === pid));
}

export function splitSeedList(list) {
  const names = (list ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  return {
    rows: names
      .filter(
        (name) =>
          name !== LIVE_SCENARIO &&
          name !== TERMINALS_SCENARIO &&
          name !== SUBAGENTS_SCENARIO &&
          name !== TEAM_SCENARIO &&
          name !== 'fixtures',
      )
      .join(','),
    live: names.includes(LIVE_SCENARIO) || names.includes('all'),
    terminals: names.includes(TERMINALS_SCENARIO),
    subagents: names.includes(SUBAGENTS_SCENARIO),
    team: names.includes(TEAM_SCENARIO),
    managerTurns: MANAGER_STARTS_SCENARIOS.some((name) => names.includes(name)),
  };
}

/** The scenarios whose chats boot also gives a live turn (rows the seeder writes too). */
export const MANAGER_STARTS_SCENARIOS = [
  'manager-starts',
  'manager-starts-asking',
];

/**
 * The states no row can be seeded in, each a stub turn sent to a seeded chat:
 * two threads left with a command running and one waiting on a permission.
 * Twins of the chat keys in `stand-manager-starts-*.ts` and of
 * `STAND_STUB_PROMPTS`.
 */
export const MANAGER_STARTS_TURNS = [
  {
    chat: 'seed-fixture-stand-mstarts-thumbnails',
    prompt: 'stand:left-command-team-member',
    leaves: 'shell_open',
  },
  {
    chat: 'seed-fixture-stand-mstarts-staging-watch',
    prompt: 'stand:left-command-team-member',
    leaves: 'shell_open',
  },
  {
    chat: 'seed-fixture-stand-mstarts-webhooks',
    prompt: 'stand:ask-permission',
    leaves: 'approval_request',
  },
];

export const LIVE_SCENARIO = 'working-threads';

/**
 * A live thread of the command-center seed's stub claude that keeps three long
 * background commands running: it needs that stub, so it never reaches a model.
 */
export const TERMINALS_SCENARIO = 'working-terminals';

/**
 * Two live threads of the command-center seed's stub claude that play
 * sub-agents: they need that stub, so they never reach a model.
 */
export const SUBAGENTS_SCENARIO = 'working-subagents';

/**
 * A live team run whose lead, the command-center seed's stub claude, calls two
 * members that keep working until the release file exists: no model call.
 */
export const TEAM_SCENARIO = 'working-team';

/**
 * The message that makes the stub claude lead that team run (twin:
 * `STAND_STUB_PROMPTS.teamLead` in the daemon's `stand-scenarios.seeder.ts`).
 */
export const STAND_TEAM_PROMPT = 'stand:team-lead';

/**
 * The message that makes the stub claude launch its background commands
 * (twin: `STAND_STUB_PROMPTS.terminals` in the daemon's `stand-scenarios.seeder.ts`).
 */
export const STAND_TERMINALS_PROMPT = 'stand:background-terminals';

/**
 * The message that makes the stub claude play a thread with sub-agents (twin:
 * `STAND_STUB_PROMPTS.subagents` in the daemon's `stand-scenarios.seeder.ts`).
 */
export const STAND_SUBAGENTS_PROMPT = 'stand:subagents';

/**
 * The message that makes the stub claude launch one background sub-agent and
 * end its turn (twin: `STAND_STUB_PROMPTS.backgroundSubagent` in the daemon's
 * `stand-scenarios.seeder.ts`).
 */
export const STAND_BACKGROUND_SUBAGENT_PROMPT = 'stand:background-subagent';

export function sameProcess(table, proc) {
  const now = table.get(proc.pid);
  return now !== undefined && now.started === proc.started;
}

// In stand mode the daemon continues no run, starts no card and restores no
// monitor by itself: its profile may hold rows copied from a real one.
export function withStandMode(base, standMode) {
  const env = { ...base };
  if (standMode) {
    env.GENIRO_STAND = '1';
  } else {
    delete env.GENIRO_STAND;
  }
  return env;
}

export const STAND_LAUNCH_ENV = 'GENIRO_STAND_LAUNCH';

export function standUiEnv(
  base,
  { profile, daemonPort, headless, standMode = true, launchId },
) {
  const env = withStandMode(
    {
      ...base,
      HOME: standHomeDir(profile),
      ENABLE_CLAUDEAI_MCP_SERVERS: 'false',
      GENIRO_UI_USER_DATA: profile,
      GENIRO_USER_DATA: profile,
      GENIRO_PORT: String(daemonPort),
    },
    standMode,
  );
  if (launchId) {
    env[STAND_LAUNCH_ENV] = launchId;
  } else {
    delete env[STAND_LAUNCH_ENV];
  }
  delete env.XDG_CONFIG_HOME;
  if (headless) {
    env.GENIRO_UI_HEADLESS = '1';
  } else {
    delete env.GENIRO_UI_HEADLESS;
  }
  return env;
}

const CLI_PROFILE_ENV_KEYS = [
  'CLAUDE_CONFIG_DIR',
  'CODEX_HOME',
  'CODEX_SQLITE_HOME',
  'CURSOR_CONFIG_DIR',
  'CURSOR_DATA_DIR',
  'GROK_HOME',
];

export function scrubbedEnv(extra = {}) {
  const env = { ...process.env };
  delete env.GENIRO_RUN_ID;
  delete env.GENIRO_RUN_OWNER;
  delete env.ELECTRON_RUN_AS_NODE;
  for (const key of CLI_PROFILE_ENV_KEYS) {
    delete env[key];
  }
  return { ...env, ...extra };
}

export async function fetchOk(url, timeoutMs = 5000) {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
    });
    await response.arrayBuffer();
    return response.ok;
  } catch {
    return false;
  }
}

export const pause = (ms) => new Promise((done) => setTimeout(done, ms));

export const CDP_TIMEOUT_MS = 15_000;

export async function pointerClick(call, box) {
  await call('Input.dispatchMouseEvent', {
    type: 'mouseMoved',
    x: box.x,
    y: box.y,
  });
  await call('Input.dispatchMouseEvent', {
    type: 'mousePressed',
    x: box.x,
    y: box.y,
    button: 'left',
    clickCount: 1,
  });
  await call('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: box.x,
    y: box.y,
    button: 'left',
    clickCount: 1,
  });
}

export async function tap(call, box) {
  const point = [{ x: box.x, y: box.y }];
  await call('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point });
  await call('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

export const cssFinder = (selector) =>
  `() => [...document.querySelectorAll(${JSON.stringify(selector)})].filter((e) => e.checkVisibility())`;

export const textFinder = (text) => `() => {
  const wanted = ${JSON.stringify(text)}.trim();
  const clickable = 'button, a, [role="button"], [role="option"], [role="menuitem"], [role="tab"], label, summary';
  const reads = (e) =>
    (e.innerText ?? '').trim() === wanted ||
    e.getAttribute('aria-label') === wanted ||
    [...e.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent).join('').trim() === wanted;
  const scopes = [...document.querySelectorAll('[role="dialog"], [role="alertdialog"]'), ...document.querySelectorAll('main'), document.body];
  const found = [];
  for (const scope of scopes) {
    if (!scope.checkVisibility()) continue;
    const hits = [...scope.querySelectorAll('*')].filter((e) => e.checkVisibility() && reads(e));
    const deepest = hits.filter((e) => !hits.some((other) => other !== e && e.contains(other)));
    for (const e of deepest) {
      const target = e.closest(clickable) ?? e;
      if (!found.includes(target)) found.push(target);
    }
  }
  return [...found.filter((e) => e.matches(clickable)), ...found.filter((e) => !e.matches(clickable))];
}`;

/** What a click prints: what was pressed, and how many the selector matched. */
export function clickLine({ tag, label, x, y, match, matches }, nth) {
  const pressed = `clicked ${tag}${label ? ` "${label}"` : ''} at ${Math.round(x)},${Math.round(y)} (match ${match} of ${matches})`;
  return matches > 1 && nth === null
    ? `${pressed}; ${matches} elements matched: pass a narrower selector or --nth <1-${matches}> to choose`
    : pressed;
}

/**
 * The page-side probe behind `cdp.mjs click`. A match with a point on screen
 * that a press reaches is pressed there, so nothing moves. Only when there is
 * none are the matches scrolled into view one at a time, what a covered one
 * scrolled being put back before the next. Each centre is read again until it
 * holds still, so a layout that moves after the scroll (a transcript snapping
 * back to its last message) is not clicked where the element used to be.
 * `nth` (from 1) takes that match alone. Resolves to the point to press with
 * the match pressed and how many there were, `{ covered }` when every match
 * is under something, `{ outOfRange }` for an `nth` past them, or null.
 */
export function clickTargetProbe(finder, { nth = null } = {}) {
  return `(async () => {
  const found = (${finder})();
  const nth = ${JSON.stringify(nth)};
  if (found.length === 0) return null;
  if (nth !== null && nth > found.length) return { outOfRange: found.length };
  const candidates = nth === null ? found : [found[nth - 1]];
  const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done, ${CLICK_SETTLE_STEP_MS})));
  const centre = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const settle = async (el) => {
    let at = centre(el);
    let still = 0;
    for (let read = 0; read < ${CLICK_SETTLE_READS} && still < 2; read += 1) {
      await frame();
      const next = centre(el);
      still = Math.abs(next.x - at.x) < 0.5 && Math.abs(next.y - at.y) < 0.5 ? still + 1 : 0;
      at = next;
    }
    return at;
  };
  const parts = [0.5, 0.3, 0.7, 0.1, 0.9];
  // What the viewport and every scroller around the element leave of it.
  const shownBox = (el) => new Promise((done) => {
    const observer = new IntersectionObserver(([entry]) => {
      observer.disconnect();
      done(entry.intersectionRect);
    });
    observer.observe(el);
  });
  const openPoint = async (el) => {
    const { left, top, width, height } = await shownBox(el);
    if (width <= 0 || height <= 0) return null;
    for (const across of parts) {
      for (const down of parts) {
        const at = { x: left + width * across, y: top + height * down };
        const hit = document.elementFromPoint(at.x, at.y);
        if (hit && (el === hit || el.contains(hit))) return at;
      }
    }
    return null;
  };
  const coverAt = (at) => {
    const top = document.elementFromPoint(at.x, at.y);
    return top ? (top.closest('[role="dialog"]')?.getAttribute('aria-label') ?? top.tagName.toLowerCase() + (top.className ? '.' + String(top.className).split(' ')[0] : '')) : 'nothing';
  };
  const press = (el, at) => ({
    x: at.x,
    y: at.y,
    tag: el.tagName.toLowerCase(),
    label: (el.getAttribute?.('aria-label') ?? el.innerText ?? '').replace(/\\s+/g, ' ').trim().slice(0, 40),
    match: found.indexOf(el) + 1,
    matches: found.length,
  });
  for (const el of candidates) {
    if (!(await openPoint(el))) continue;
    await settle(el);
    const at = await openPoint(el);
    if (at) return press(el, at);
  }
  const scrollsOf = (el) => {
    const held = [];
    for (let node = el.parentElement ?? el.getRootNode?.().host; node; node = node.parentElement ?? node.getRootNode?.().host) {
      held.push([node, node.scrollLeft, node.scrollTop]);
    }
    return held;
  };
  let covered = null;
  for (const el of candidates) {
    const held = scrollsOf(el);
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const rest = await settle(el);
    const at = await openPoint(el);
    if (at) return press(el, at);
    covered ??= coverAt(rest);
    for (const [node, left, top] of held) {
      if (node.scrollLeft !== left || node.scrollTop !== top) node.scrollTo({ left, top, behavior: 'instant' });
    }
  }
  return { covered };
})()`;
}

export const REACH_MIN_PX = 44;

/**
 * The page-side probe behind `cdp.mjs reach`: every visible control's press
 * area, measured by hit-testing along its centre lines (so an invisible
 * `::after` box counts and whatever lies over it does not), and every point
 * of a control's own box that another control's invisible box takes.
 */
export const REACH_PROBE = `(() => {
  const SEL = 'button, a[href], [role=button], [role=tab], [role=option], [role=menuitem], [role=menuitemradio], [role=menuitemcheckbox], [role=switch], [role=checkbox], [role=radio], [role=link], input:not([type=hidden]), select, textarea, summary, [tabindex]:not([tabindex="-1"])';
  const FIELD = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]), textarea, select, [contenteditable=""], [contenteditable=true]';
  const W = innerWidth, H = innerHeight, SPAN = 60;
  const shown = (el) => el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const controls = [...document.querySelectorAll(SEL)].filter((el) => {
    if (!shown(el) || el.disabled || el.closest('[inert], [aria-hidden="true"]')) return false;
    const r = el.getBoundingClientRect();
    return r.width >= 1 && r.height >= 1 && r.bottom > 0 && r.top < H && r.right > 0 && r.left < W;
  });
  const controlAt = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return null;
    return document.elementFromPoint(x, y)?.closest(SEL) ?? null;
  };
  const owns = (el, x, y) => {
    const hit = controlAt(x, y);
    return hit !== null && (hit === el || el.contains(hit));
  };
  const nameOf = (el) => (el.getAttribute('aria-label') || el.getAttribute('title') || el.innerText || el.value || el.placeholder || el.tagName.toLowerCase()).trim().replace(/\\s+/g, ' ').slice(0, 48);
  const inside = (r, x, y) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;
  const items = controls.map((el) => {
    const r = el.getBoundingClientRect();
    const cx = Math.min(Math.max(r.left + r.width / 2, 0), W - 1);
    const cy = Math.min(Math.max(r.top + r.height / 2, 0), H - 1);
    const covered = !owns(el, cx, cy);
    let left = 0, right = 0, up = 0, down = 0;
    if (!covered) {
      while (left < SPAN && owns(el, cx - left - 1, cy)) left++;
      while (right < SPAN && owns(el, cx + right + 1, cy)) right++;
      while (up < SPAN && owns(el, cx, cy - up - 1)) up++;
      while (down < SPAN && owns(el, cx, cy + down + 1)) down++;
    }
    const takenBy = [];
    if (!covered) {
      const xs = [r.left + 1, cx, r.right - 1], ys = [r.top + 1, cy, r.bottom - 1];
      for (const x of xs) for (const y of ys) {
        const hit = controlAt(x, y);
        if (!hit || hit === el || el.contains(hit) || hit.contains(el)) continue;
        if (inside(hit.getBoundingClientRect(), x, y)) continue;
        const who = nameOf(hit);
        if (!takenBy.includes(who)) takenBy.push(who);
      }
    }
    return {
      name: nameOf(el),
      slot: el.getAttribute('data-slot') ?? el.closest('[data-slot]')?.getAttribute('data-slot') ?? null,
      field: el.matches(FIELD),
      x: Math.round(r.left), y: Math.round(r.top),
      w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10,
      pressW: covered ? 0 : left + right + 1,
      pressH: covered ? 0 : up + down + 1,
      covered,
      takenBy,
    };
  });
  return { url: location.hash, theme: document.documentElement.dataset.theme ?? null, vw: W, vh: H, items };
})()`;

/** What `cdp.mjs reach` prints: the controls whose press area is under 44px either way, the fields apart, and every box that takes a neighbour's. */
export function summarizeReach(probe, min = REACH_MIN_PX) {
  const open = probe.items.filter((item) => !item.covered);
  const short = (item) => item.pressW < min - 0.5 || item.pressH < min - 0.5;
  const line = (item) => ({
    name: item.name,
    slot: item.slot,
    at: `${item.x},${item.y}`,
    seen: `${item.w}x${item.h}`,
    press: `${item.pressW}x${item.pressH}`,
  });
  return {
    url: probe.url,
    theme: probe.theme,
    viewport: `${probe.vw}x${probe.vh}`,
    controls: open.filter((item) => !item.field).length,
    fields: open.filter((item) => item.field).length,
    covered: probe.items.length - open.length,
    under: open.filter((item) => !item.field && short(item)).map(line),
    fieldsUnder: open.filter((item) => item.field && short(item)).map(line),
    overlaps: open
      .filter((item) => item.takenBy.length > 0)
      .map((item) => ({ ...line(item), takenBy: item.takenBy })),
  };
}

export const CLICK_SETTLE_STEP_MS = 50;
export const CLICK_SETTLE_READS = 40;

const realOr = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

/**
 * The page the app's own window loads, as a launch records it: the dev
 * server's URL, the built `renderer/index.html`, or, for a packaged app, the
 * folder of its bundle.
 */
export function rendererUrlOf(mode, { worktree, bundle, viteUrl }) {
  if (mode === 'dev') {
    return viteUrl;
  }
  if (mode === 'app') {
    return pathToFileURL(`${realOr(bundle)}/`).href;
  }
  const page = join(worktree, 'apps', 'ui', 'out', 'renderer', 'index.html');
  return pathToFileURL(realOr(page)).href;
}

/**
 * Whether a CDP target is the main window `renderer` (`rendererUrlOf`) names,
 * whose route is `#/…`: the app's pop-out and hidden windows load `#<view>?…`.
 */
export function isRendererTarget(target, renderer) {
  if (target.type !== 'page' || !renderer || !URL.canParse(target.url)) {
    return false;
  }
  const url = new URL(target.url);
  const own = new URL(renderer);
  if (url.hash !== '' && !url.hash.startsWith('#/')) {
    return false;
  }
  if (own.protocol !== 'file:') {
    return url.origin === own.origin && url.pathname === own.pathname;
  }
  if (url.protocol !== 'file:') {
    return false;
  }
  const page = realOr(fileURLToPath(url));
  const path = fileURLToPath(own);
  return path.endsWith('/')
    ? page.startsWith(path) && page.endsWith('/renderer/index.html')
    : page === path;
}

export async function pageTargets(port) {
  let response;
  try {
    response = await fetch(`http://127.0.0.1:${port}/json/list`, {
      signal: AbortSignal.timeout(CDP_TIMEOUT_MS),
    });
  } catch {
    throw new Error(
      `no CDP endpoint answers on port ${port}; is the stand up?`,
    );
  }
  return (await response.json()).filter((target) => target.type === 'page');
}

/** One websocket session on a page target; every call fails after 15 s, and `on` hears its events. */
export async function cdpSession(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const listeners = new Map();
  ws.onmessage = (event) => {
    const message = JSON.parse(String(event.data));
    if (message.method) {
      for (const listener of listeners.get(message.method) ?? []) listener(message.params);
      return;
    }
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  };
  const on = (method, listener) => {
    listeners.set(method, [...(listeners.get(method) ?? []), listener]);
    return () => listeners.set(method, (listeners.get(method) ?? []).filter((l) => l !== listener));
  };
  await new Promise((done, fail) => {
    ws.onopen = done;
    ws.onerror = () =>
      fail(new Error(`cannot open ${target.webSocketDebuggerUrl}`));
    setTimeout(
      () => fail(new Error('websocket: no answer in 15s')),
      CDP_TIMEOUT_MS,
    ).unref();
  });
  const call = (method, params = {}) =>
    new Promise((done, fail) => {
      const callId = ++id;
      pending.set(callId, (message) =>
        message.error
          ? fail(new Error(`${method}: ${message.error.message}`))
          : done(message.result),
      );
      ws.send(JSON.stringify({ id: callId, method, params }));
      setTimeout(
        () =>
          fail(new Error(`${method}: no answer in ${CDP_TIMEOUT_MS / 1000}s`)),
        CDP_TIMEOUT_MS,
      ).unref();
    });
  const evaluate = async (expression) => {
    const result = await call('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.exception?.description ??
          result.exceptionDetails.text ??
          'evaluate failed',
      );
    }
    return result.result?.value;
  };
  return { call, evaluate, on, close: () => ws.close() };
}

export async function closeBrowser(cdpPort, timeoutMs = 5000) {
  try {
    const version = await (
      await fetch(`http://127.0.0.1:${cdpPort}/json/version`, {
        signal: AbortSignal.timeout(timeoutMs),
      })
    ).json();
    const ws = new WebSocket(version.webSocketDebuggerUrl);
    await new Promise((done, fail) => {
      ws.onopen = done;
      ws.onerror = fail;
      setTimeout(() => fail(new Error('open timeout')), timeoutMs).unref();
    });
    ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
    await pause(200);
    ws.close();
    return true;
  } catch {
    return false;
  }
}

/**
 * TERM, then KILL, only for the processes of the given list that are still
 * the same process (pid and start time) when the signal goes out.
 */
export async function signalList(
  list,
  { graceMs = 8000, log = () => {} } = {},
) {
  const alive = () => {
    const table = readProcessTable();
    return list.filter((proc) => sameProcess(table, proc));
  };
  const send = (procs, signal) => {
    for (const proc of procs) {
      try {
        process.kill(proc.pid, signal);
      } catch {
        // already gone
      }
    }
  };
  let left = alive();
  if (left.length > 0) {
    log(`TERM ${left.map((proc) => proc.pid).join(' ')}`);
    send(left, 'SIGTERM');
    const deadline = Date.now() + graceMs;
    while ((left = alive()).length > 0 && Date.now() < deadline) {
      await pause(250);
    }
  }
  if (left.length > 0) {
    log(`KILL ${left.map((proc) => proc.pid).join(' ')}`);
    send(left, 'SIGKILL');
    const deadline = Date.now() + 3000;
    while ((left = alive()).length > 0 && Date.now() < deadline) {
      await pause(250);
    }
  }
  return left;
}

export function formatProc(proc) {
  return `${String(proc.pid).padStart(7)} ${String(proc.ppid).padStart(7)}  ${proc.command.slice(0, 160)}`;
}

// Without these two flags Chromium reads its "Safe Storage" key from the
// login Keychain and macOS asks the user for their password.
export const BROWSER_KEYCHAIN_FLAGS = [
  '--use-mock-keychain',
  '--password-store=basic',
];

export const PHONES_ROOT = join(STANDS_ROOT, 'phones');
export const PHONE_WIDTH = { min: 320, max: 480, default: 390 };
export const PHONE_HEIGHT = 844;
export const PHONE_SCALE = 3;

/** The `cdp.mjs` chain that makes a page a phone: a headless window is never narrower than 500px, so the width is set over CDP on every connection. */
export const phoneDrive = (launchId, width) =>
  `node scripts/stand/cdp.mjs ${launchId} phone ${width}x${PHONE_HEIGHT} then`;
export const PHONE_USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';

/** The phone's CDP port: its slot's stand CDP port + 6, which no stand port uses. */
export function phonePort(slot) {
  return slotPorts(slot).cdp + 6;
}

export function parsePhoneWidth(value) {
  const width = Number(value);
  if (
    !Number.isInteger(width) ||
    width < PHONE_WIDTH.min ||
    width > PHONE_WIDTH.max
  ) {
    throw new Error(
      `--width must be a whole number of pixels ${PHONE_WIDTH.min}-${PHONE_WIDTH.max}, got "${value}"`,
    );
  }
  return width;
}

export function phoneProfileDir(port, id) {
  return join(PHONES_ROOT, `phone-${port}-${id}`);
}

export const phoneStatePath = (port) => join(PHONES_ROOT, `phone-${port}.json`);

export const phoneLogPath = (profile) => `${profile}.log`;

/** A one-off profile this helper made: a direct child of PHONES_ROOT named phone-<port>-<id>. */
export function isPhoneProfile(profile) {
  const target = resolve(profile);
  return (
    !isRealProfile(target) &&
    dirname(target) === PHONES_ROOT &&
    /^phone-\d+-[0-9a-f]+$/.test(basename(target))
  );
}

export function phoneChromeArgs({ profile, port }) {
  return [
    '--headless=new',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${profile}`,
    ...BROWSER_KEYCHAIN_FLAGS,
    '--no-first-run',
    '--no-default-browser-check',
    `--force-device-scale-factor=${PHONE_SCALE}`,
    `--user-agent=${PHONE_USER_AGENT}`,
    'about:blank',
  ];
}

export function missingKeychainFlags(args) {
  return BROWSER_KEYCHAIN_FLAGS.filter((flag) => !args.includes(flag));
}

const CHROME_FOR_TESTING_APP =
  'Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing';

function newestFirst(names) {
  const parts = (name) => (name.match(/\d+/g) ?? []).map(Number);
  return [...names].sort((a, b) => {
    const left = parts(a);
    const right = parts(b);
    for (let at = 0; at < Math.max(left.length, right.length); at++) {
      const gap = (right[at] ?? 0) - (left[at] ?? 0);
      if (gap !== 0) {
        return gap;
      }
    }
    return 0;
  });
}

function listDir(dir) {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

/** Where a Chrome for Testing may sit, best first: agent-browser's own, then Playwright's cache. */
export function chromeForTestingPaths({ home, env, list }) {
  const browsers = join(home, '.agent-browser', 'browsers');
  const paths = newestFirst(
    list(browsers).filter((name) => name.startsWith('chrome-')),
  ).map((name) => join(browsers, name, CHROME_FOR_TESTING_APP));
  const caches = [
    env.PLAYWRIGHT_BROWSERS_PATH,
    join(home, 'Library', 'Caches', 'ms-playwright'),
  ].filter(Boolean);
  for (const cache of caches) {
    for (const name of newestFirst(
      list(cache).filter((entry) => /^chromium-\d+$/.test(entry)),
    )) {
      for (const arch of ['chrome-mac-arm64', 'chrome-mac-x64', 'chrome-mac']) {
        paths.push(join(cache, name, arch, CHROME_FOR_TESTING_APP));
      }
    }
  }
  return paths;
}

export function findChromeForTesting({
  home = homedir(),
  env = process.env,
  exists = existsSync,
  list = listDir,
} = {}) {
  const chosen = env.GENIRO_PHONE_CHROME;
  if (chosen) {
    if (PROTECTED_PATH.test(chosen)) {
      throw new Error(
        `GENIRO_PHONE_CHROME "${chosen}" is an installed application, never the phone's browser`,
      );
    }
    if (!exists(chosen)) {
      throw new Error(`GENIRO_PHONE_CHROME "${chosen}" does not exist`);
    }
    return chosen;
  }
  const found = chromeForTestingPaths({ home, env, list }).find((path) =>
    exists(path),
  );
  if (!found) {
    throw new Error(
      'no Chrome for Testing found under ~/.agent-browser/browsers or the Playwright cache: run "agent-browser install" or "npx playwright install chromium", or set GENIRO_PHONE_CHROME',
    );
  }
  return found;
}

export function readPhoneRecords() {
  return listDir(PHONES_ROOT)
    .filter((name) => /^phone-\d+\.json$/.test(name))
    .map((name) => {
      try {
        return JSON.parse(readFileSync(join(PHONES_ROOT, name), 'utf8'));
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

/**
 * Why `phone.mjs stop <pid>` must refuse, or null. A phone is stopped only
 * when its record exists and the live process is still the one recorded: same
 * start time, same profile, same port, same user. A recycled pid fails here.
 */
export function checkPhoneStop({ pid, record, proc, uid }) {
  if (!Number.isInteger(pid) || pid <= 1) {
    return `"${pid}" is not a process id`;
  }
  if (!record || record.pid !== pid) {
    return `pid ${pid} is not a phone this helper started: no record of it`;
  }
  if (!isPhoneProfile(record.profile)) {
    return `the record of pid ${pid} names a profile that is not a phone's scratch profile: ${record.profile}`;
  }
  if (proc === undefined) {
    return null;
  }
  if (proc.uid !== uid) {
    return `pid ${pid} is owned by another user`;
  }
  if (proc.started !== record.started) {
    return `pid ${pid} now belongs to another process (started ${proc.started}, the phone started ${record.started})`;
  }
  if (
    !hasArgument(proc.command, `--user-data-dir=${record.profile}`) ||
    !hasArgument(proc.command, `--remote-debugging-port=${record.port}`)
  ) {
    return `pid ${pid} does not run with the phone's profile and port`;
  }
  return null;
}

/** Whether `command` holds `argument` as a whole argument, not inside a longer path or word. */
export function hasArgument(command, argument) {
  for (
    let at = command.indexOf(argument);
    at !== -1;
    at = command.indexOf(argument, at + 1)
  ) {
    const before = at === 0 ? ' ' : command[at - 1];
    const after = command[at + argument.length] ?? ' ';
    if (before === ' ' && after === ' ') {
      return true;
    }
  }
  return false;
}

/**
 * The roots of what `phone.mjs` signals: the recorded browser (same pid and
 * start time) and any process started with exactly its `--user-data-dir=<profile>`
 * argument. A process that only names the profile or its log is never one; the
 * browser's helpers join as its descendants.
 */
export function phoneProcessPids(table, record) {
  const profileArgument = `--user-data-dir=${record.profile}`;
  return [...table.values()]
    .filter(
      (proc) =>
        (proc.pid === record.pid && proc.started === record.started) ||
        hasArgument(proc.command, profileArgument),
    )
    .map((proc) => proc.pid);
}
