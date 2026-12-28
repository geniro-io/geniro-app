import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

import { pidsOfLaunch } from './launch.mjs';
import {
  STANDS_ROOT,
  descendantsOf,
  listenerPids,
  readProcessTable,
  sameProcess,
  worktreeKey,
} from './lib.mjs';

/**
 * Who holds each slot and each worktree. The file's write lock makes "read the
 * holder, then take it" one step between boots, and a boot that dies drops it.
 */
export const CLAIMS_DB = join(STANDS_ROOT, 'claims.db');

const LOCK_WAIT_MS = 15_000;

function withClaims(path, work) {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path, { timeout: LOCK_WAIT_MS });
  try {
    db.exec('BEGIN IMMEDIATE');
    db.exec(
      `CREATE TABLE IF NOT EXISTS claims (
        name TEXT PRIMARY KEY,
        pid INTEGER NOT NULL,
        started TEXT NOT NULL,
        worktree TEXT NOT NULL
      ) STRICT`,
    );
    const result = work(db);
    db.exec('COMMIT');
    return result;
  } finally {
    db.close();
  }
}

/** A process as a claim names it; refused when `ps` gives no start time, since such a claim could never be told dead. */
export function claimOwner(pid, worktree, table = readProcessTable()) {
  const started = table.get(pid)?.started;
  if (!started) {
    throw new Error(`cannot read when process ${pid} started`);
  }
  return { pid, started, worktree };
}

/** Takes `name` for `owner`: null once it is taken, or the live owner that has it. */
function claim(
  name,
  owner,
  { path = CLAIMS_DB, readTable = readProcessTable } = {},
) {
  return withClaims(path, (db) => {
    const holder = db
      .prepare('SELECT pid, started, worktree FROM claims WHERE name = ?')
      .get(name);
    if (holder && sameProcess(readTable(), holder)) {
      return { ...holder };
    }
    db.prepare('INSERT OR REPLACE INTO claims VALUES (?, ?, ?, ?)').run(
      name,
      owner.pid,
      owner.started,
      owner.worktree,
    );
    return null;
  });
}

const slotName = (slot) => `slot-${slot}`;

export const claimSlot = (slot, owner, options) =>
  claim(slotName(slot), owner, options);

const treeName = (worktree) => `tree-${worktreeKey(worktree)}`;

/** Held while a boot of `worktree` or the stand it started runs: one of each at a time. */
export const claimWorktree = (worktree, owner, options) =>
  claim(treeName(worktree), owner, options);

export function worktreeHolder(
  worktree,
  { path = CLAIMS_DB, readTable = readProcessTable } = {},
) {
  return withClaims(path, (db) => {
    const holder = db
      .prepare('SELECT pid, started, worktree FROM claims WHERE name = ?')
      .get(treeName(worktree));
    return holder && sameProcess(readTable(), holder) ? { ...holder } : null;
  });
}

/** Gives every claim of `from` to `to`, so they stay taken while that one runs. */
export function handOverClaims(from, to, { path = CLAIMS_DB } = {}) {
  withClaims(path, (db) =>
    db
      .prepare(
        'UPDATE claims SET pid = ?, started = ? WHERE pid = ? AND started = ?',
      )
      .run(to.pid, to.started, from.pid, from.started),
  );
}

export function releaseSlot(slot, owner, { path = CLAIMS_DB } = {}) {
  withClaims(path, (db) =>
    db
      .prepare('DELETE FROM claims WHERE name = ? AND pid = ? AND started = ?')
      .run(slotName(slot), owner.pid, owner.started),
  );
}

export function releaseClaims(owner, { path = CLAIMS_DB } = {}) {
  withClaims(path, (db) =>
    db
      .prepare('DELETE FROM claims WHERE pid = ? AND started = ?')
      .run(owner.pid, owner.started),
  );
}

const holderLine = (port, pid, table) =>
  `port ${port} is held by pid ${pid} (${table.get(pid)?.command.slice(0, 120) ?? 'unknown command'})`;

const slotListeners = (ports) =>
  [ports.daemon, ports.cdp].flatMap((port) =>
    listenerPids(port).map((pid) => ({ port, pid })),
  );

/** Who already listens on a slot's ports, as a line to print, or null when both are free. */
export function portHolder(ports) {
  const [first] = slotListeners(ports);
  return first ? holderLine(first.port, first.pid, readProcessTable()) : null;
}

/**
 * A listener on a slot's ports that is neither in the tree of `parentPid` nor
 * started for the launch, or null. Such a port is never worth waiting on.
 */
export function foreignHolder({ ports, parentPid, launchId }) {
  const listening = slotListeners(ports).filter(({ pid }) => pid !== parentPid);
  if (listening.length === 0) {
    return null;
  }
  const table = readProcessTable();
  const own = new Set([
    ...descendantsOf(table, [parentPid]),
    ...pidsOfLaunch(
      listening.map(({ pid }) => pid),
      launchId,
    ),
  ]);
  const found = listening.find(({ pid }) => table.has(pid) && !own.has(pid));
  return found
    ? `${holderLine(found.port, found.pid, table)}, which this stand did not start`
    : null;
}
