#!/usr/bin/env node
import { existsSync, realpathSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import {
  assertUnderKillCap,
  buildKillList,
  callerProcesses,
  cdpListenerToClose,
  checkPathShape,
  closeBrowser,
  cwdPids,
  descendantsOf,
  forgetLoginProfiles,
  formatProc,
  listenerPids,
  parseSlot,
  pause,
  profilesOfOtherStands,
  readEnvironments,
  readProcessTable,
  readStandState,
  removeStandLogins,
  resolveWorktree,
  sameProcess,
  signalList,
  slotPorts,
  standOwnedPids,
  standProfilesOf,
  standProfilesToStop,
  standStatePath,
} from './lib.mjs';
import {
  checkLaunchRecord,
  launchRoots,
  parseLaunchId,
  readLaunchRecord,
  updateLaunchRecord,
} from './launch.mjs';
import { worktreeHolder } from './slot-claim.mjs';

const USAGE =
  'usage: node scripts/stand/stop.mjs <absolute worktree path> [--launch <id>] [--slot k] [--dry-run]\n  Stops the processes a stand of the worktree started; others in its folder are listed and left alone.\n  --launch <id>  only the processes that launch started; a stopped, failed or foreign launch is refused';

const SWEEP_MS = 20_000;
const SWEEP_QUIET_ROUNDS = 2;
const LEFT_ALONE_SHOWN = 20;

/** The launch a stop is scoped to: the one named, which must be this worktree's stand, else the one its last boot recorded. */
export function launchToStop({
  named,
  worktree,
  state,
  read = readLaunchRecord,
}) {
  const id = named === undefined ? state?.launchId : parseLaunchId(named);
  if (id === undefined || id === null) {
    return null;
  }
  const record = read(id);
  if (named === undefined) {
    return record?.worktree === worktree ? record : null;
  }
  if (record === null) {
    throw new Error(`no launch ${id} is recorded`);
  }
  if (record.kind !== 'stand' || record.worktree !== worktree) {
    throw new Error(
      `launch ${id} is ${record.kind === 'stand' ? `the stand of ${record.worktree}` : `a ${record.kind}`}, not a stand of ${worktree}; nothing was signalled`,
    );
  }
  const problem = checkLaunchRecord(id, record);
  if (problem) {
    throw new Error(`${problem}; nothing was signalled`);
  }
  return record;
}

export function stopRoots({ named, launch, table }) {
  const roots = launch ? launchRoots(table, launch) : [];
  if (named && roots.length === 0) {
    throw new Error(
      `launch ${launch.launchId} has none of its recorded processes left (gone, or the pid now belongs to another process); nothing was signalled. What it left behind is stopped without --launch`,
    );
  }
  return roots;
}

function targetWorktree(path) {
  if (path && existsSync(path)) {
    return { worktree: resolveWorktree(path), gone: false };
  }
  const error = checkPathShape(path, homedir());
  if (error) {
    throw new Error(error);
  }
  const target = resolve(path);
  if (readStandState(target) === null) {
    throw new Error(
      `"${target}" does not exist and no stand was booted from it`,
    );
  }
  return { worktree: target, gone: true };
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      slot: { type: 'string' },
      launch: { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      help: { type: 'boolean' },
    },
  });
  if (values.help || positionals.length !== 1) {
    throw new Error(USAGE);
  }
  const { worktree, gone } = targetWorktree(positionals[0]);
  const state = readStandState(worktree);
  const launch = launchToStop({ named: values.launch, worktree, state });
  const slot = parseSlot(values.slot) ?? launch?.slot ?? state?.slot;
  const ports = slot === undefined ? null : slotPorts(slot);

  const named = values.launch !== undefined;
  const notHeld = (profiles, table) => {
    const held = profilesOfOtherStands(worktree, table);
    return profiles.filter((profile) => !held.has(profile));
  };
  const planKill = (table) => {
    const scope = named
      ? { launchIds: [launch.launchId] }
      : {
          profiles: notHeld(standProfilesToStop(worktree, state), table),
        };
    const own = new Set([
      ...stopRoots({ named: false, launch, table }),
      ...standOwnedPids(table, readEnvironments(), scope),
    ]);
    return buildKillList(table, [...own], {
      uid: process.getuid(),
      keep: callerProcesses(table, process.pid),
      trustRoots: named,
      bundle: launch?.app ?? undefined,
    });
  };

  const table = readProcessTable();
  stopRoots({ named, launch, table });
  const { kill, kept, overCap } = planKill(table);
  if (!named && kill.length === 0) {
    const booting = worktreeHolder(worktree);
    if (booting) {
      throw new Error(
        `boot (pid ${booting.pid}) is still starting; wait for it or interrupt it, then stop again`,
      );
    }
  }
  const owned = descendantsOf(
    table,
    kill.map((proc) => proc.pid),
  );
  const foreign = [];
  if (ports) {
    for (const port of [ports.daemon, ports.cdp]) {
      for (const pid of listenerPids(port)) {
        if (!owned.has(pid)) {
          foreign.push({ port, pid, command: table.get(pid)?.command ?? '?' });
        }
      }
    }
  }
  const caller = callerProcesses(table, process.pid);
  const listed = new Set([...kill, ...kept].map((proc) => proc.pid));
  const leftAlone = named
    ? []
    : cwdPids(worktree)
        .filter((pid) => table.has(pid) && !listed.has(pid) && !caller.has(pid))
        .map((pid) => table.get(pid));

  console.log(`worktree ${worktree}${gone ? ' (folder gone)' : ''}`);
  if (launch) {
    console.log(
      `launch ${launch.launchId} (${launch.mode ?? 'dev'}, ${launch.status})`,
    );
  }
  console.log(
    ports
      ? `slot ${slot}: daemon port ${ports.daemon}, cdp port ${ports.cdp}`
      : 'slot unknown: cwd processes only (pass --slot)',
  );
  console.log(`to stop (${kill.length}):`);
  console.log('    pid    ppid  command');
  kill.forEach((proc) => console.log(formatProc(proc)));
  if (kept.length > 0) {
    console.log(`kept (${kept.length}):`);
    kept.forEach((proc) =>
      console.log(`${formatProc(proc)}  [${proc.reason}]`),
    );
  }
  if (leftAlone.length > 0) {
    console.log(
      `in the worktree but not started by its stand, left alone (${leftAlone.length}):`,
    );
    leftAlone
      .slice(0, LEFT_ALONE_SHOWN)
      .forEach((proc) => console.log(formatProc(proc)));
  }
  foreign.forEach((entry) =>
    console.log(
      `port ${entry.port} is held by pid ${entry.pid} outside ${named ? 'this launch' : "this worktree's stand"}, left alone: ${entry.command.slice(0, 120)}`,
    ),
  );

  assertUnderKillCap({ kill, overCap });
  if (values['dry-run']) {
    console.log(
      JSON.stringify({
        dryRun: true,
        worktree,
        launchId: launch?.launchId ?? null,
        slot: slot ?? null,
        stop: kill.map((p) => p.pid),
        kept: kept.map((p) => p.pid),
        leftAlone: leftAlone.map((p) => p.pid),
      }),
    );
    return;
  }

  const cdpListener = ports
    ? cdpListenerToClose(listenerPids(ports.cdp), kill)
    : undefined;
  if (cdpListener !== undefined && (await closeBrowser(ports.cdp))) {
    console.log('sent Browser.close');
    const deadline = Date.now() + 10_000;
    while (Date.now() < deadline) {
      const now = readProcessTable();
      if (!kill.some((proc) => sameProcess(now, proc))) {
        break;
      }
      await pause(250);
    }
  }
  const signalled = [...kill];
  const log = (line) => console.log(line);
  await signalList(kill, { log });
  const deadline = Date.now() + SWEEP_MS;
  let quiet = kill.length === 0 ? SWEEP_QUIET_ROUNDS : 0;
  while (quiet < SWEEP_QUIET_ROUNDS && Date.now() < deadline) {
    await pause(1000);
    const late = planKill(readProcessTable());
    if (late.kill.length === 0) {
      quiet += 1;
      continue;
    }
    quiet = 0;
    assertUnderKillCap(late);
    console.log(`started while stopping (${late.kill.length}):`);
    late.kill.forEach((proc) => console.log(formatProc(proc)));
    signalled.push(...late.kill);
    await signalList(late.kill, { log });
  }
  const after = readProcessTable();
  const survivors = signalled.filter((proc) => sameProcess(after, proc));

  const busy = ports
    ? [ports.daemon, ports.cdp].filter((port) => listenerPids(port).length > 0)
    : [];
  const loginsLeft = [];
  if (survivors.length === 0) {
    const cleaned = [];
    for (const profile of named
      ? [launch.profile]
      : notHeld(standProfilesOf(worktree, state), after)) {
      try {
        removeStandLogins(profile);
        cleaned.push(profile);
      } catch (error) {
        loginsLeft.push(profile);
        console.error(
          `could not remove the login links of ${profile}: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
    forgetLoginProfiles(worktree, cleaned);
  }
  if (
    survivors.length === 0 &&
    busy.length === 0 &&
    loginsLeft.length === 0 &&
    state?.worktree === worktree &&
    (!named || state.launchId === launch.launchId)
  ) {
    rmSync(standStatePath(worktree), { force: true });
  }
  if (launch && survivors.length === 0 && busy.length === 0) {
    updateLaunchRecord(launch.launchId, {
      status: 'stopped',
      stoppedAt: new Date().toISOString(),
    });
  }
  const result = {
    worktree,
    launchId: launch?.launchId ?? null,
    slot: slot ?? null,
    stopped: signalled.map((p) => p.pid),
    kept: kept.map((p) => p.pid),
    leftAlone: leftAlone.map((p) => p.pid),
    survivors: survivors.map((p) => p.pid),
    portsBusy: busy,
    loginsLeft,
  };
  console.log(JSON.stringify(result));
  if (survivors.length > 0 || busy.length > 0 || loginsLeft.length > 0) {
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  });
}
