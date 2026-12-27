import {
  linkSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { startedSince } from './launch.mjs';
import {
  STANDS_ROOT,
  descendantsOf,
  listenerPids,
  readProcessTable,
  worktreeKey,
} from './lib.mjs';

/**
 * A claim is `<name>.<n>` (a slot, or a worktree being booted), holding its
 * owner's pid and start time, and the highest n holds the name: a dead owner's
 * claim is taken over by creating n+1, which only one process can do.
 */
export const CLAIMS_ROOT = join(STANDS_ROOT, 'claims');

const CLAIM_FILE = /^(slot-\d+|tree-.+)\.(\d+)$/;

function claimFiles(root) {
  let names;
  try {
    names = readdirSync(root);
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
  return names.flatMap((file) => {
    const match = CLAIM_FILE.exec(file);
    return match
      ? [{ name: match[1], n: Number(match[2]), path: join(root, file) }]
      : [];
  });
}

const claimsOf = (name, root) =>
  claimFiles(root)
    .filter((file) => file.name === name)
    .sort((a, b) => b.n - a.n);

export function readClaim(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

/** The process table is read only after the claim, so an owner that just started is in it. */
const isLive = (claim, readTable) =>
  claim !== null && readTable().get(claim.pid)?.started === claim.started;

function tempWith(path, owner) {
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(owner)}\n`);
  return temp;
}

function createExclusive(path, owner) {
  const temp = tempWith(path, owner);
  try {
    linkSync(temp, path);
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') {
      return false;
    }
    throw error;
  } finally {
    rmSync(temp, { force: true });
  }
}

/** Takes `name` for `owner`: `{ path }` of the claim made, or `{ holder }`, the live owner that has it. */
function claim(
  name,
  owner,
  { root = CLAIMS_ROOT, readTable = readProcessTable } = {},
) {
  mkdirSync(root, { recursive: true });
  for (;;) {
    const [latest] = claimsOf(name, root);
    const holder = latest ? readClaim(latest.path) : null;
    if (isLive(holder, readTable)) {
      return { holder };
    }
    const path = join(root, `${name}.${(latest?.n ?? 0) + 1}`);
    if (!createExclusive(path, owner)) {
      continue;
    }
    const [top, ...older] = claimsOf(name, root);
    if (top.path !== path) {
      rmSync(path, { force: true });
      continue;
    }
    older.forEach((file) => rmSync(file.path, { force: true }));
    return { path };
  }
}

export const claimSlot = (slot, owner, options) =>
  claim(`slot-${slot}`, owner, options);

/** Held while a boot of `worktree` or the stand it started runs: one of each at a time. */
export const claimWorktree = (worktree, owner, options) =>
  claim(`tree-${worktreeKey(worktree)}`, owner, options);

/** Gives a claim this process holds to another one, so it stays taken while that one runs. */
export function handOverClaim(path, owner) {
  renameSync(tempWith(path, owner), path);
}

export function releaseClaim(path) {
  if (path) {
    rmSync(path, { force: true });
  }
}

/** Removes what a stopped stand of `worktree` left claimed; a claim of a running process stays. */
export function releaseDeadClaims(
  worktree,
  { root = CLAIMS_ROOT, readTable = readProcessTable } = {},
) {
  for (const { path } of claimFiles(root)) {
    const claim = readClaim(path);
    if (claim?.worktree === worktree && !isLive(claim, readTable)) {
      releaseClaim(path);
    }
  }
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
 * A listener on a slot's ports that this boot neither spawned (the tree of
 * `parentPid`) nor left behind (started since `since`, running from one of
 * `marks`), or null. Such a port is never worth waiting on.
 */
export function foreignHolder({ ports, parentPid, since, marks }) {
  const listening = slotListeners(ports).filter(({ pid }) => pid !== parentPid);
  if (listening.length === 0) {
    return null;
  }
  const table = readProcessTable();
  const tree = descendantsOf(table, [parentPid]);
  const found = listening.find(({ pid }) => {
    const proc = table.get(pid);
    return (
      proc !== undefined &&
      !tree.has(pid) &&
      !(
        startedSince(proc.started, since) &&
        marks.some((mark) => proc.command.includes(mark))
      )
    );
  });
  return found
    ? `${holderLine(found.port, found.pid, table)}, which this stand did not start`
    : null;
}
