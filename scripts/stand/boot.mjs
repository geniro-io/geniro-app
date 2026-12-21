#!/usr/bin/env node
import { execFileSync, spawn } from 'node:child_process';
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { betterSqliteUnderElectron } from '../check-native.mjs';

import {
  LIVE_SCENARIO,
  STAND_BACKGROUND_SUBAGENT_PROMPT,
  STAND_AGENTS_OFF_DIR,
  STAND_RENDERER_SETTLE,
  STAND_SUBAGENTS_PROMPT,
  STAND_TERMINALS_PROMPT,
  STANDS_ROOT,
  STAND_TEAM_PROMPT,
  SUBAGENTS_SCENARIO,
  TEAM_SCENARIO,
  TERMINALS_SCENARIO,
  assertWorkingAgentRunnable,
  buildKillList,
  callerProcesses,
  cdpSession,
  defaultProfile,
  fetchOk,
  hasListener,
  isRealProfile,
  isRendererTarget,
  isScratchProfile,
  isStandAlive,
  listenerPids,
  pageTargets,
  parseBootArgs,
  parseSlot,
  parseViteUrl,
  pause,
  pickSlot,
  linkStandLogins,
  prepareStandHome,
  readAllStandStates,
  readProfileSettings,
  readProcessTable,
  readStandState,
  rememberLoginProfile,
  removeStandLogins,
  resolveWorktree,
  scrubbedEnv,
  signalList,
  slotPorts,
  splitSeedList,
  standStatePath,
  standUiEnv,
  withStandMode,
  writeStandProfileSettings,
} from './lib.mjs';

const USAGE = `usage: node scripts/stand/boot.mjs <absolute worktree path> [options]
  --slot k          port slot 0-9 (default: the lowest free one)
  --profile <dir>   scratch userData (default: ${STANDS_ROOT}/<worktree>-slot<k>)
  --fresh           wipe the default profile first
  --seed <list>     seed the profile: waiting-question, long-transcript, waterfall-figures, large-team-transcript, board-states, chat-cards, command-center, rich-thread, relay-thread, crowded-threads, pool-big-figures, readme (not in all), working-threads, working-terminals, working-subagents, working-team, all, or fixtures
                    (working-threads starts two live threads on the agent's light model once the stand is up;
                    working-terminals starts one thread of the command-center stub claude with three background commands;
                    working-subagents starts two threads of that stub that play sub-agents;
                    working-team starts a team run of that stub whose builder and reviewer work until release)
  --working-agent <cli>  the CLI for working-threads: claude (default), codex or cursor-agent
  --timeout <s>     how long to wait for the stand (default 300)
  --no-build        skip building the daemon
  --no-stand-mode   run the seed and the daemon without GENIRO_STAND, as on a real profile: every boot stamps
                    the unstamped runs it finds as its own, runs continue after a restart, the autopilot and
                    schedules run; the profile must still be a scratch one under ${STANDS_ROOT}, never a real
                    user's profile
  --real-agents     leave the agent CLIs real. By default the profile's cliPaths pins claude, cursor-agent,
                    codex and grok that a seed has not stubbed to a stub in <profile>/${STAND_AGENTS_OFF_DIR}/
                    that answers --version and fails every turn with a message, so nothing pressed on the
                    stand (a message, Move stage, Run now) starts a real agent on your account; this flag
                    spends it, and working-threads needs it unless a seed stubs that agent. Every stand runs
                    under its own HOME (<profile>/home) with claude's account connectors off, so its agents
                    and Settings → MCP servers show only the MCP servers of that folder; this flag links the
                    Mac's Keychain folder and codex auth.json into it, just before the app starts, so the real
                    CLIs stay signed in. A CLI writes through those links into the real stores, as it would under
                    your own home (a refreshed token has to land there); the agents still run as you, so this
                    hides config, it is no sandbox. The links go when the boot fails and when stop.mjs runs
  --headed          show the window; by default the stand runs headless: no window, no Dock icon, no focus taken`;

const tail = (path, lines = 25) => {
  try {
    return readFileSync(path, 'utf8').split('\n').slice(-lines).join('\n');
  } catch {
    return '';
  }
};

function fail(message, details = {}) {
  const error = new Error(message);
  error.details = details;
  throw error;
}

function runLogged(command, args, { cwd, env, log, what }) {
  const fd = openSync(log, 'a');
  try {
    execFileSync(command, args, { cwd, env, stdio: ['ignore', fd, fd] });
  } catch {
    fail(`${what} failed`, { log, logTail: tail(log) });
  } finally {
    closeSync(fd);
  }
}

function checkInstall(worktree) {
  const electronVite = join(
    worktree,
    'node_modules',
    'electron-vite',
    'bin',
    'electron-vite.js',
  );
  const electron = join(
    worktree,
    'node_modules',
    'electron',
    'dist',
    'Electron.app',
    'Contents',
    'MacOS',
    'Electron',
  );
  if (!existsSync(electronVite) || !existsSync(electron)) {
    fail(`dependencies are missing in ${worktree}: run pnpm install there`);
  }
  const sqlite = betterSqliteUnderElectron({
    root: worktree,
    electron,
    env: scrubbedEnv(),
  });
  if (!sqlite.ok) {
    fail(
      `better-sqlite3 does not load under Electron in ${worktree} (${sqlite.reason}): run pnpm rebuild:native there`,
    );
  }
  return { electronVite, electron };
}

export function prepareProfile(worktree, slot, values) {
  const profile = values.profile
    ? resolve(values.profile)
    : defaultProfile(worktree, slot);
  if (isRealProfile(profile)) {
    fail(`refusing ${profile}: that is a real Geniro profile`);
  }
  const table = readProcessTable();
  const holder = readAllStandStates().find(
    (state) => state.profile === profile && isStandAlive(state, table),
  );
  if (holder) {
    fail(
      `profile ${profile} is in use by the stand of ${holder.worktree} (slot ${holder.slot}); stop it first`,
    );
  }
  if (values.fresh) {
    if (!isScratchProfile(profile)) {
      fail(`--fresh only wipes profiles under ${STANDS_ROOT}`);
    }
    rmSync(profile, { recursive: true, force: true });
  }
  mkdirSync(profile, { recursive: true });
  writeStandProfileSettings(profile, values['real-agents']);
  prepareStandHome(profile);
  rmSync(join(profile, 'daemon.json'), { force: true });
  return profile;
}

async function waitFor(label, deadline, probe, parentPid, log) {
  while (Date.now() < deadline) {
    const value = await probe();
    if (value) {
      return value;
    }
    try {
      process.kill(parentPid, 0);
    } catch {
      fail(`the stand exited while waiting for ${label}`, {
        log,
        logTail: tail(log),
      });
    }
    await pause(1000);
  }
  fail(`timed out waiting for ${label}`, { log, logTail: tail(log) });
}

async function rendererEval(cdpPort, expression) {
  let session;
  try {
    const target = (await pageTargets(cdpPort)).find(isRendererTarget);
    if (!target) {
      return undefined;
    }
    session = await cdpSession(target);
    return await session.evaluate(expression);
  } catch {
    return undefined;
  } finally {
    session?.close();
  }
}

const WORKING_THREADS = 2;

async function daemonRequest(daemonUrl, token, method, path, body) {
  const response = await fetch(`${daemonUrl}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) {
    fail(
      `${method} ${path} answered ${response.status}: ${(await response.text()).slice(0, 300)}`,
    );
  }
  return response.json();
}

/**
 * Rows cannot make a thread read as working after a boot (the daemon settles
 * orphaned runs and counts background work only from live events), so this
 * starts real turns on the CLI's light model that wait on a release file for
 * up to about 30 minutes. Touching the file ends them; so does the stand's
 * stop, whose daemon reaps its agents.
 */
async function startWorkingThreads(
  daemonUrl,
  token,
  profile,
  agentKind,
  deadline,
  parentPid,
  log,
) {
  const capabilities = await daemonRequest(
    daemonUrl,
    token,
    'GET',
    '/v1/capabilities',
  );
  const agent = capabilities.agents.find((entry) => entry.agent === agentKind);
  if (!agent) {
    fail(
      `--working-agent ${agentKind} is not an agent this daemon knows: ${capabilities.agents.map((entry) => entry.agent).join(', ')}`,
    );
  }
  const dir = join(profile, LIVE_SCENARIO);
  mkdirSync(dir, { recursive: true });
  const stopFile = join(dir, 'release');
  rmSync(stopFile, { force: true });
  const text = `Run exactly this command with the Bash tool, with a timeout of 600000 ms, and nothing else: until [ -f ${JSON.stringify(stopFile)} ]; do sleep 2; done\nWhen it returns, run it again, three times in all. Then reply with the single word: done.`;
  const runIds = [];
  for (let index = 1; index <= WORKING_THREADS; index++) {
    const run = await daemonRequest(daemonUrl, token, 'POST', '/v1/chats', {
      agentKind,
      cwd: dir,
      title: `Working thread ${index}`,
      ...(agent.lightModel ? { model: agent.lightModel } : {}),
      approval: 'auto',
    });
    await daemonRequest(
      daemonUrl,
      token,
      'POST',
      `/v1/chats/${run.id}/messages`,
      { text },
    );
    runIds.push(run.id);
  }
  await waitFor(
    'the working threads to run their command',
    deadline,
    async () => {
      const chats = await daemonRequest(daemonUrl, token, 'GET', '/v1/chats');
      let busy = 0;
      for (const id of runIds) {
        const status = chats.find((row) => row.id === id)?.status;
        const { items } = await daemonRequest(
          daemonUrl,
          token,
          'GET',
          `/v1/chats/${id}/items`,
        );
        const error = items.find((item) => item.kind === 'error');
        if (status !== 'running' || error) {
          fail(
            `working thread ${id} stopped (${status}): ${error?.payload?.message ?? 'no error row'}`,
          );
        }
        if (items.some((item) => item.kind === 'tool_call')) {
          busy += 1;
        }
      }
      return busy === runIds.length ? true : null;
    },
    parentPid,
    log,
  );
  return {
    agent: agentKind,
    model: agent.lightModel ?? null,
    runIds,
    stopFile,
  };
}

/**
 * The command-center seed's stub claude, and only that: the profile's claude
 * whose cliPaths entry is the stub, so a stand never reaches a model or the
 * user's account. Refused otherwise.
 */
function assertStubClaude(profile, scenario) {
  const stub = join(profile, 'stand-cli', 'claude');
  const cliPath = readProfileSettings(profile).cliPaths?.claude ?? null;
  if (cliPath !== stub || !existsSync(stub)) {
    fail(
      `${scenario} needs the command-center seed's stub claude: add command-center to --seed`,
    );
  }
}

async function threadItems(daemonUrl, token, runId) {
  const { items } = await daemonRequest(
    daemonUrl,
    token,
    'GET',
    `/v1/chats/${runId}/items`,
  );
  return items;
}

/** Starts one chat of the stub claude with its message and returns the run id. */
async function startStubChat(daemonUrl, token, dir, title, text) {
  const run = await daemonRequest(daemonUrl, token, 'POST', '/v1/chats', {
    agentKind: 'claude',
    cwd: dir,
    title,
    approval: 'auto',
  });
  await daemonRequest(
    daemonUrl,
    token,
    'POST',
    `/v1/chats/${run.id}/messages`,
    { text },
  );
  return run.id;
}

/**
 * One thread of the stub claude that keeps three long background commands
 * running until the release file exists.
 */
async function startTerminalsThread(
  daemonUrl,
  token,
  profile,
  deadline,
  parentPid,
  log,
) {
  assertStubClaude(profile, TERMINALS_SCENARIO);
  const dir = join(profile, LIVE_SCENARIO);
  mkdirSync(dir, { recursive: true });
  rmSync(join(dir, 'release'), { force: true });
  const runId = await startStubChat(
    daemonUrl,
    token,
    dir,
    'Working thread with terminals',
    STAND_TERMINALS_PROMPT,
  );
  await waitFor(
    'the terminals thread to start its background commands',
    deadline,
    async () => {
      const items = await threadItems(daemonUrl, token, runId);
      const error = items.find((item) => item.kind === 'error');
      if (error) {
        fail(`terminals thread ${runId} failed: ${error.payload?.message}`);
      }
      return items.filter((item) => item.kind === 'shell_open').length >= 3
        ? true
        : null;
    },
    parentPid,
    log,
  );
  return { runId, stopFile: join(dir, 'release') };
}

/**
 * Two threads of the stub claude that play sub-agents: one launches two that
 * finish first and three more, two of them held open until the release file
 * exists; the other launches one background sub-agent and ends its turn.
 */
async function startSubagentThreads(
  daemonUrl,
  token,
  profile,
  deadline,
  parentPid,
  log,
) {
  assertStubClaude(profile, SUBAGENTS_SCENARIO);
  const dir = join(profile, LIVE_SCENARIO);
  mkdirSync(dir, { recursive: true });
  rmSync(join(dir, 'release'), { force: true });
  const syncRunId = await startStubChat(
    daemonUrl,
    token,
    dir,
    'Sub-agents at work',
    STAND_SUBAGENTS_PROMPT,
  );
  const backgroundRunId = await startStubChat(
    daemonUrl,
    token,
    dir,
    'Waiting for a background sub-agent',
    STAND_BACKGROUND_SUBAGENT_PROMPT,
  );
  await waitFor(
    'the sub-agents thread to launch its five sub-agents',
    deadline,
    async () => {
      const items = await threadItems(daemonUrl, token, syncRunId);
      const error = items.find((item) => item.kind === 'error');
      if (error) {
        fail(
          `sub-agents thread ${syncRunId} failed: ${error.payload?.message}`,
        );
      }
      return items.filter(
        (item) => item.kind === 'tool_call' && item.payload?.name === 'Agent',
      ).length >= 5
        ? true
        : null;
    },
    parentPid,
    log,
  );
  await waitFor(
    'the background thread to start its sub-agent',
    deadline,
    async () => {
      const items = await threadItems(daemonUrl, token, backgroundRunId);
      const error = items.find((item) => item.kind === 'error');
      if (error) {
        fail(
          `background thread ${backgroundRunId} failed: ${error.payload?.message}`,
        );
      }
      return items.some(
        (item) => item.kind === 'tool_call' && item.payload?.parentToolUseId,
      )
        ? true
        : null;
    },
    parentPid,
    log,
  );
  return {
    runIds: [syncRunId, backgroundRunId],
    stopFile: join(dir, 'release'),
  };
}

const STAND_TEAM_SLUG = 'stand-working-team';

/** The team the working-team scenario runs: three stub claude members, the lead calling the other two. */
const STAND_TEAM = {
  name: 'Working team',
  mode: 'lead',
  members: [
    { id: 'lead', name: 'Lead', role: 'Splits the work and answers the user', agent: 'claude', approval: 'auto' },
    { id: 'builder', name: 'Builder', role: 'Makes the change', agent: 'claude', approval: 'auto' },
    { id: 'reviewer', name: 'Reviewer', role: 'Reviews the change', agent: 'claude', approval: 'auto' },
  ],
  triggers: [{ kind: 'first-message', member: 'lead' }],
  instructionBlocks: [],
};

/**
 * One team run of the stub claude: the lead calls the builder and the reviewer
 * and ends its turn, and both keep working until the release file exists.
 */
async function startTeamThread(daemonUrl, token, profile, deadline, parentPid, log) {
  assertStubClaude(profile, TEAM_SCENARIO);
  const dir = join(profile, LIVE_SCENARIO);
  mkdirSync(dir, { recursive: true });
  rmSync(join(dir, 'release'), { force: true });
  await daemonRequest(daemonUrl, token, 'PUT', `/v1/teams/${STAND_TEAM_SLUG}`, {
    team: STAND_TEAM,
  });
  const run = await daemonRequest(
    daemonUrl,
    token,
    'POST',
    `/v1/teams/${STAND_TEAM_SLUG}/runs`,
    { cwd: dir, prompt: STAND_TEAM_PROMPT },
  );
  await daemonRequest(daemonUrl, token, 'PATCH', `/v1/chats/${run.id}`, {
    title: 'Team at work',
  });
  await waitFor(
    'the team run to have its builder and reviewer working',
    deadline,
    async () => {
      const nodes = await daemonRequest(
        daemonUrl,
        token,
        'GET',
        `/v1/teams/runs/${run.id}/nodes`,
      );
      const failed = nodes.find((node) => node.status === 'failed');
      if (failed) {
        fail(`team run ${run.id}: ${failed.memberId} failed`);
      }
      const working = new Set(
        nodes
          .filter((node) => node.status === 'running')
          .map((node) => node.memberId),
      );
      return working.has('builder') && working.has('reviewer') ? true : null;
    },
    parentPid,
    log,
  );
  return { runId: run.id, stopFile: join(dir, 'release') };
}

/**
 * Stops what this boot spawned: the parent's tree, plus slot listeners left
 * orphaned when the parent died first (the slot was free before the spawn).
 */
async function stopWhatWeStarted(parentPid, ports) {
  const table = readProcessTable();
  const orphans = [ports.daemon, ports.cdp]
    .flatMap((port) => listenerPids(port))
    .filter((pid) => table.get(pid)?.ppid === 1);
  const { kill } = buildKillList(table, [parentPid, ...orphans], {
    uid: process.getuid(),
    keep: callerProcesses(table, process.pid),
    trustRoots: true,
  });
  await signalList(kill);
}

async function main() {
  const { values, positionals } = parseBootArgs(process.argv.slice(2));
  if (values.help || positionals.length !== 1) {
    fail(USAGE);
  }
  const worktree = resolveWorktree(positionals[0]);
  const timeoutMs = Number(values.timeout) * 1000;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    fail('--timeout must be a positive number of seconds');
  }

  if (values.profile && isRealProfile(values.profile)) {
    fail(`refusing ${resolve(values.profile)}: that is a real Geniro profile`);
  }

  const previous = readStandState(worktree);
  if (previous && isStandAlive(previous, readProcessTable())) {
    fail(
      `a stand from this worktree is already running (slot ${previous.slot}); stop it first: node scripts/stand/stop.mjs ${JSON.stringify(worktree)}`,
      { running: previous },
    );
  }

  const requested = parseSlot(values.slot);
  const slot = requested ?? pickSlot(hasListener);
  if (slot === null) {
    fail('every port slot 0-9 is taken');
  }
  const ports = slotPorts(slot);
  if (
    requested !== undefined &&
    (hasListener(ports.daemon) || hasListener(ports.cdp))
  ) {
    fail(
      `slot ${slot} is taken: port ${ports.daemon} or ${ports.cdp} has a listener`,
    );
  }

  const { electronVite } = checkInstall(worktree);
  const standMode = !values['no-stand-mode'];
  if (!standMode && values.profile && !isScratchProfile(values.profile)) {
    fail(`--no-stand-mode only runs on profiles under ${STANDS_ROOT}`);
  }
  const profile = prepareProfile(worktree, slot, values);
  const log = join(profile, 'stand.log');
  writeFileSync(log, '');
  const env = scrubbedEnv();

  if (!values['no-build']) {
    runLogged(
      process.execPath,
      [
        join(worktree, 'node_modules', 'turbo', 'bin', 'turbo'),
        'run',
        'build',
        '--filter=@geniro/daemon',
        '--output-logs=errors-only',
      ],
      {
        cwd: worktree,
        env,
        log: join(profile, 'build.log'),
        what: 'the daemon build',
      },
    );
  }
  if (!existsSync(join(worktree, 'apps', 'daemon', 'dist', 'main.js'))) {
    fail(
      'apps/daemon/dist/main.js is missing: run pnpm build in the worktree, or drop --no-build',
    );
  }
  const seed = splitSeedList(values.seed);
  if (values.seed) {
    // The seed takes the profile's identity the way its daemon will.
    const seedEnv = withStandMode(
      { ...env, GENIRO_USER_DATA: profile, GENIRO_SEED_CWD: worktree },
      standMode,
    );
    if (seed.rows) {
      seedEnv.GENIRO_SEED_SCENARIOS = seed.rows;
    }
    runLogged('pnpm', ['--filter', '@geniro/daemon', 'seed'], {
      cwd: worktree,
      env: seedEnv,
      log: join(profile, 'seed.log'),
      what: 'the seed',
    });
  }
  if (seed.live) {
    assertWorkingAgentRunnable(profile, values['working-agent']);
  }

  if (values['real-agents']) {
    rememberLoginProfile(worktree, profile);
    linkStandLogins(profile);
  }
  let child;
  try {
    const out = openSync(log, 'a');
    child = spawn(
      process.execPath,
      [electronVite, 'dev', '--', `--remote-debugging-port=${ports.cdp}`],
      {
        cwd: join(worktree, 'apps', 'ui'),
        env: standUiEnv(env, {
          profile,
          daemonPort: ports.daemon,
          headless: !values.headed,
          standMode,
        }),
        detached: true,
        stdio: ['ignore', out, out],
      },
    );
    child.unref();
    closeSync(out);
  } catch (error) {
    removeStandLogins(profile);
    throw error;
  }
  const parentPid = child.pid;

  try {
    const deadline = Date.now() + timeoutMs;
    const daemonUrl = `http://127.0.0.1:${ports.daemon}`;
    await waitFor(
      'the daemon on /health/check',
      deadline,
      () => fetchOk(`${daemonUrl}/health/check`),
      parentPid,
      log,
    );
    const pidfile = join(profile, 'daemon.json');
    const daemon = await waitFor(
      'daemon.json',
      deadline,
      () => {
        try {
          const record = JSON.parse(readFileSync(pidfile, 'utf8'));
          return record.port === ports.daemon ? record : null;
        } catch {
          return null;
        }
      },
      parentPid,
      log,
    );
    const viteUrl = await waitFor(
      'the vite URL',
      deadline,
      async () => {
        const url = parseViteUrl(readFileSync(log, 'utf8'));
        return url && (await fetchOk(url)) ? url : null;
      },
      parentPid,
      log,
    );
    const electronPid = await waitFor(
      'the CDP port',
      deadline,
      async () => {
        const pid = listenerPids(ports.cdp)[0];
        return pid &&
          (await fetchOk(`http://127.0.0.1:${ports.cdp}/json/version`))
          ? pid
          : null;
      },
      parentPid,
      log,
    );
    await waitFor(
      'the renderer',
      deadline,
      async () => {
        const state = await rendererEval(ports.cdp, STAND_RENDERER_SETTLE);
        return state === 'done' ? state : null;
      },
      parentPid,
      log,
    );

    const workingThreads = seed.live
      ? await startWorkingThreads(
          daemonUrl,
          daemon.token,
          profile,
          values['working-agent'],
          deadline,
          parentPid,
          log,
        )
      : null;
    const subagentsThreads = seed.subagents
      ? await startSubagentThreads(
          daemonUrl,
          daemon.token,
          profile,
          deadline,
          parentPid,
          log,
        )
      : null;
    const teamThread = seed.team
      ? await startTeamThread(
          daemonUrl,
          daemon.token,
          profile,
          deadline,
          parentPid,
          log,
        )
      : null;
    const terminalsThread = seed.terminals
      ? await startTerminalsThread(
          daemonUrl,
          daemon.token,
          profile,
          deadline,
          parentPid,
          log,
        )
      : null;

    const stand = {
      slot,
      worktree,
      profile,
      standMode,
      realAgents: values['real-agents'],
      log,
      pids: { parent: parentPid, electron: electronPid, daemon: daemon.pid },
      ports: {
        daemon: ports.daemon,
        cdp: ports.cdp,
        vite: Number(new URL(viteUrl).port),
      },
      urls: {
        vite: viteUrl,
        daemon: daemonUrl,
        health: `${daemonUrl}/health/check`,
      },
      daemonJson: pidfile,
      headless: !values.headed,
      seeded: values.seed ?? null,
      workingThreads,
      terminalsThread,
      subagentsThreads,
      teamThread,
      startedAt: new Date().toISOString(),
    };
    mkdirSync(STANDS_ROOT, { recursive: true });
    writeFileSync(
      standStatePath(worktree),
      `${JSON.stringify(stand, null, 2)}\n`,
    );
    console.log(JSON.stringify(stand));
  } catch (error) {
    try {
      await stopWhatWeStarted(parentPid, ports);
    } finally {
      removeStandLogins(profile);
    }
    throw error;
  }
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error) => {
    console.log(
      JSON.stringify({
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        ...(error?.details ?? {}),
      }),
    );
    process.exitCode = 1;
  });
}
