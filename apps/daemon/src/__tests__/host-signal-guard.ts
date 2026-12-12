import { ChildProcess, execFileSync } from 'node:child_process';

export interface RefusedSignal {
  pid: number;
  signal: string | number | undefined;
}

interface GuardState {
  spawned: Set<number>;
  seen: Set<number>;
  refused: RefusedSignal[];
}

const STATE = Symbol.for('geniro.daemon-spec.host-signal-guard');
const MAX_HOPS = 64;

type GuardHost = typeof globalThis & { [STATE]?: GuardState };

interface InternalChildProcess {
  spawn(this: ChildProcess, options: unknown): unknown;
}

interface ProcessRow {
  pid: number;
  ppid: number;
  pgid: number;
}

function readTable(): ProcessRow[] {
  return execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,pgid='], {
    encoding: 'utf8',
  })
    .trim()
    .split('\n')
    .map((line) => line.trim().split(/\s+/).map(Number))
    .map(([pid = 0, ppid = 0, pgid = 0]) => ({ pid, ppid, pgid }));
}

/**
 * A pid with no process and no process group left is no longer this worker's:
 * the kernel hands it to the next process, which may be a stranger's or a
 * double's invented pid. A leader that exited stays while its group lives.
 */
function forgetExited(state: GuardState, table: ProcessRow[]): void {
  const live = new Set(table.flatMap((row) => [row.pid, row.pgid]));
  for (const pids of [state.spawned, state.seen]) {
    for (const pid of pids) {
      if (!live.has(pid)) {
        pids.delete(pid);
      }
    }
  }
}

function noteDescendants(state: GuardState, table: ProcessRow[]): void {
  const parentOf = new Map(table.map((row) => [row.pid, row.ppid]));
  const mine = (pid: number) =>
    pid === process.pid || state.spawned.has(pid) || state.seen.has(pid);
  for (const row of table) {
    let at = row.pid;
    for (let hop = 0; hop < MAX_HOPS && at > 1; hop++) {
      if (mine(at)) {
        state.seen.add(row.pid);
        break;
      }
      at = parentOf.get(at) ?? 0;
    }
  }
}

function isOwn(state: GuardState, pid: number, table: ProcessRow[]): boolean {
  const target = Math.abs(pid);
  const mine = (candidate: number) =>
    candidate === process.pid ||
    state.spawned.has(candidate) ||
    state.seen.has(candidate);
  if (mine(target)) {
    return true;
  }
  return pid < 0 && table.some((row) => row.pgid === target && mine(row.pid));
}

function refusal(pid: number): Error {
  return Object.assign(new Error(`kill ESRCH ${pid}`), {
    code: 'ESRCH',
    errno: -3,
    syscall: 'kill',
  });
}

/**
 * Keeps every spec in this worker from signalling a process or group it did
 * not start: a double's invented pid (4242, 999, …) reaches the real kill
 * through `killProcessGroup` and its escalation timer, and on a busy machine
 * that pid can be someone's real process. A signal to anything outside the
 * worker's own tree is answered as the kernel answers for a missing process,
 * and nothing is sent.
 */
export function installHostSignalGuard(): void {
  const host = globalThis as GuardHost;
  if (host[STATE] !== undefined) {
    return;
  }
  const state: GuardState = {
    spawned: new Set(),
    seen: new Set(),
    refused: [],
  };
  host[STATE] = state;

  const prototype = ChildProcess.prototype as unknown as InternalChildProcess;
  const spawn = prototype.spawn;
  prototype.spawn = function guardedSpawn(this: ChildProcess, options) {
    const result = spawn.call(this, options);
    if (typeof this.pid === 'number') {
      state.spawned.add(this.pid);
    }
    return result;
  };

  const kill = process.kill.bind(process);
  process.kill = function guardedKill(
    pid: number,
    signal?: string | number,
  ): true {
    if (signal === 0) {
      return kill(pid, signal);
    }
    const table = readTable();
    forgetExited(state, table);
    noteDescendants(state, table);
    if (!isOwn(state, pid, table)) {
      state.refused.push({ pid, signal });
      throw refusal(pid);
    }
    return kill(pid, signal);
  };
}

export function refusedSignals(): readonly RefusedSignal[] {
  return (globalThis as GuardHost)[STATE]?.refused ?? [];
}
