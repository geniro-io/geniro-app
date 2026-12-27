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
  readProcessTable,
  readStandState,
  removeStandLogins,
  resolveWorktree,
  sameProcess,
  signalList,
  slotPorts,
  standProfilesOf,
  standStatePath,
} from './lib.mjs';
import {
  checkLaunchRecord,
  launchRoots,
  parseLaunchId,
  readLaunchRecord,
  updateLaunchRecord,
} from './launch.mjs';
import { releaseDeadClaims } from './slot-claim.mjs';

const USAGE =
  'usage: node scripts/stand/stop.mjs <absolute worktree path> [--launch <id>] [--slot k] [--dry-run]\n  --launch <id>  only the processes that launch recorded, still the same pid and start time, and their descendants; a stopped, failed or foreign launch is refused';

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

/**
 * The roots a stop starts from: for a named launch only its own recorded
 * processes, still the same pid and start time (a stale record whose
 * processes are gone or reused names none, and is refused); otherwise every
 * process whose folder is in the worktree.
 */
export function stopRoots({ named, launch, table, cwd }) {
  if (!named) {
    return cwd;
  }
  const roots = launchRoots(table, launch);
  if (roots.length === 0) {
    throw new Error(
      `launch ${launch.launchId} has none of its recorded processes left (gone, or the pid now belongs to another process); nothing was signalled. Leftovers in the worktree are stopped without --launch`,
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

  const table = readProcessTable();
  const named = values.launch !== undefined;
  const own = new Set(
    stopRoots({
      named,
      launch,
      table,
      cwd: named ? [] : cwdPids(worktree),
    }),
  );
  const owned = descendantsOf(table, [...own]);
  const foreign = [];
  if (ports) {
    for (const port of [ports.daemon, ports.cdp]) {
      for (const pid of listenerPids(port)) {
        if (owned.has(pid)) {
          own.add(pid);
        } else {
          foreign.push({ port, pid, command: table.get(pid)?.command ?? '?' });
        }
      }
    }
  }
  const keep = callerProcesses(table, process.pid);
  const { kill, kept, overCap } = buildKillList(table, [...own], {
    uid: process.getuid(),
    keep,
    trustRoots: named,
    bundle: launch?.app ?? undefined,
  });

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
  foreign.forEach((entry) =>
    console.log(
      `port ${entry.port} is held by pid ${entry.pid} outside ${named ? 'this launch' : 'this worktree'}, left alone: ${entry.command.slice(0, 120)}`,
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
  const survivors = await signalList(kill, {
    log: (line) => console.log(line),
  });

  const busy = ports
    ? [ports.daemon, ports.cdp].filter((port) => listenerPids(port).length > 0)
    : [];
  const loginsLeft = [];
  if (survivors.length === 0) {
    const cleaned = [];
    for (const profile of named
      ? [launch.profile]
      : standProfilesOf(worktree, state)) {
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
    releaseDeadClaims(worktree);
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
    stopped: kill.map((p) => p.pid),
    kept: kept.map((p) => p.pid),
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
