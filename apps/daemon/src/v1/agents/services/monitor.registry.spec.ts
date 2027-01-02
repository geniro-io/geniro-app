import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  MonitorEvent,
  MonitorOwner,
  MonitorStartOutcome,
} from '../chat.types';
import { MONITOR_CONVERSATION_MAX, MONITOR_RUN_MAX } from '../chat.types';
import {
  configureChildJournal,
  resetChildJournal,
} from '../utils/child-journal';
import {
  installChildKillGuard,
  KILL_GUARD_USER_ZDOTDIR_ENV,
} from '../utils/child-kill-guard';
import type * as managedStream from '../utils/managed-stream';
import {
  type ManagedStream,
  type ManagedStreamEnd,
  startManagedStream,
} from '../utils/managed-stream';
import { MonitorRegistry } from './monitor.registry';
import { ProcessRegistry } from './process-registry';

vi.mock('../utils/managed-stream', async (importOriginal) => {
  const actual = await importOriginal<typeof managedStream>();
  return { ...actual, startManagedStream: vi.fn(actual.startManagedStream) };
});

const owner: MonitorOwner = {
  runId: 'run-1',
  memberId: 'agent',
  caller: 'agent',
  conversationId: null,
  callId: null,
  target: 'chat',
};

const FOREVER = 'while true; do sleep 1; done';

function groupAlive(pgid: number): boolean {
  try {
    process.kill(-pgid, 0);
    return true;
  } catch {
    return false;
  }
}

async function groupGone(pgid: number): Promise<boolean> {
  // Up to 4 s: a group that ignored SIGTERM is killed after a 2 s grace.
  for (let i = 0; i < 80; i += 1) {
    if (!groupAlive(pgid)) {
      return true;
    }
    await new Promise((resolve) => {
      setTimeout(resolve, 50);
    });
  }
  return false;
}

function endOf(
  registry: MonitorRegistry,
): Promise<Extract<MonitorEvent, { type: 'end' }>> {
  return new Promise((resolve) => {
    const off = registry.subscribe((event) => {
      if (event.type === 'end') {
        off();
        resolve(event);
      }
    });
  });
}

describe('MonitorRegistry', () => {
  let dir: string;
  let processes: ProcessRegistry;
  let registry: MonitorRegistry;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'monitor-registry-'));
    // The shell reads its start-up files from here, never from the developer's.
    vi.stubEnv('HOME', dir);
    vi.stubEnv('ZDOTDIR', dir);
    vi.stubEnv(KILL_GUARD_USER_ZDOTDIR_ENV, undefined);
    processes = new ProcessRegistry();
    registry = new MonitorRegistry(processes);
  });

  afterEach(async () => {
    registry.stopRun(owner.runId, 'teardown');
    await registry.settled(owner.runId, 5000);
    resetChildJournal();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });

  it('delivers 1, 2 and 3 in batches, then ends with exit code 0 and wakes', async () => {
    const events: MonitorEvent[] = [];
    const gate = join(dir, 'next');
    let batches = 0;
    registry.subscribe((event) => {
      events.push(event);
      if (event.type === 'batch') {
        batches += 1;
        writeFileSync(`${gate}${batches}`, '');
      }
    });
    const ended = endOf(registry);
    // Each line waits for the one before to arrive, so no stall merges them.
    // A test cut short leaves no shell: its folder goes, at the latest with the run.
    const waitFor = (n: number): string =>
      `until [ -e "${gate}${n}" ] || [ ! -d "${dir}" ]; do sleep 0.05; done`;
    expect(
      registry.start({
        owner,
        command: `echo 1; ${waitFor(1)}; echo 2; ${waitFor(2)}; echo 3`,
        description: 'count',
        timeoutMs: 60_000,
      }),
    ).toEqual({ status: 'started', id: 'm1', alsoRunning: [] });
    const end = await ended;

    expect(events[0]?.type).toBe('start');
    const delivered = events.flatMap((event) =>
      event.type === 'batch'
        ? event.batch.lines
        : event.type === 'end'
          ? (event.batch?.lines ?? [])
          : [],
    );
    expect(delivered).toEqual(['1', '2', '3']);
    expect(
      events.filter((event) => event.type === 'batch').length,
    ).toBeGreaterThan(1);
    expect(end.end).toEqual({ kind: 'exit', code: 0 });
    expect(end.wake).toBe(true);
    expect(registry.isRunning(owner.runId)).toBe(false);
  });

  it('files the shell under its own ProcessRegistry key, never the bare run id, and journals its group', async () => {
    const journal = configureChildJournal(join(dir, 'children.json'));
    registry.start({
      owner,
      command: FOREVER,
      description: 'loop',
      timeoutMs: 10_000,
    });
    const [listed] = registry.list(owner.runId);
    expect(processes.has(owner.runId)).toBe(false);
    expect(processes.has(`monitor:${owner.runId}:m1`)).toBe(true);
    expect(journal.live().map((child) => child.pid)).toContain(listed?.pid);
  });

  describe('limits, over monitors with no process behind them', () => {
    const endings: (() => void)[] = [];

    function heldStream(): ManagedStream & { end: () => void } {
      let end = (): void => {};
      const ended = new Promise<ManagedStreamEnd>((resolve) => {
        end = () => resolve({ code: null, signal: 'SIGTERM', timedOut: false });
      });
      return { pid: null, stop: () => {}, ended, end };
    }

    beforeEach(() => {
      vi.mocked(startManagedStream).mockImplementation(() => {
        const stream = heldStream();
        endings.push(stream.end);
        return stream;
      });
    });

    afterEach(() => {
      for (const end of endings.splice(0)) {
        end();
      }
      vi.mocked(startManagedStream).mockReset();
    });

    /** Start `count` loops as `caller`, each a command of its own. */
    function fill(caller: string, count: number): string[] {
      return Array.from({ length: count }, (_, i) => {
        const outcome = registry.start({
          owner: { ...owner, caller },
          command: `${FOREVER} # ${caller} ${i}`,
          description: `${caller} ${i + 1}`,
          timeoutMs: 10_000,
        });
        return outcome.status;
      });
    }

    const oneMore = (caller: string): MonitorStartOutcome =>
      registry.start({
        owner: { ...owner, caller },
        command: `${FOREVER} # ${caller} one more`,
        description: 'one more',
        timeoutMs: 10_000,
      });

    it('counts the limit per conversation: a full lead leaves a builder its own room', () => {
      expect(new Set(fill('lead', MONITOR_CONVERSATION_MAX))).toEqual(
        new Set(['started']),
      );
      expect(oneMore('builder').status).toBe('started');
    });

    it("refuses a conversation's monitor past its own limit, naming the ones it can stop and counting the others", () => {
      fill('lead', MONITOR_CONVERSATION_MAX);
      fill('builder', 2);
      const refused = oneMore('lead');
      expect(refused).toEqual({
        status: 'refused',
        reason: expect.stringContaining(
          `this conversation already runs ${MONITOR_CONVERSATION_MAX} monitors`,
        ),
      });
      const reason = 'reason' in refused ? refused.reason : '';
      expect(reason).toContain('m1 (lead 1)');
      expect(reason).toContain('m8 (lead 8)');
      expect(reason).not.toContain('builder 1');
      expect(reason).toContain('2 more belong to other conversations');
    });

    it('frees a slot of the conversation as soon as it stops one', () => {
      fill('lead', MONITOR_CONVERSATION_MAX);
      registry.stop(owner.runId, 'm3', 'agent', 'lead');
      expect(oneMore('lead').status).toBe('started');
    });

    it(`holds the whole thread to ${MONITOR_RUN_MAX} monitors however many conversations start them`, () => {
      fill('lead', MONITOR_CONVERSATION_MAX);
      fill('builder', MONITOR_CONVERSATION_MAX);
      fill('reviewer', MONITOR_CONVERSATION_MAX);
      expect(registry.list(owner.runId)).toHaveLength(MONITOR_RUN_MAX);
      const refused = oneMore('tester');
      expect(refused).toEqual({
        status: 'refused',
        reason: expect.stringContaining(
          `this thread already runs ${MONITOR_RUN_MAX} monitors`,
        ),
      });
      const reason = 'reason' in refused ? refused.reason : '';
      expect(reason).toContain('none of them is yours to stop');
      expect(reason).not.toContain('lead 1');
      expect(registry.list(owner.runId)).toHaveLength(MONITOR_RUN_MAX);
    });

    it('names what a conversation can stop when the thread, not the conversation, is full', () => {
      fill('lead', MONITOR_CONVERSATION_MAX);
      fill('builder', MONITOR_CONVERSATION_MAX);
      fill('reviewer', MONITOR_CONVERSATION_MAX - 2);
      fill('tester', 2);
      const refused = oneMore('tester');
      const reason = 'reason' in refused ? refused.reason : '';
      expect(reason).toContain('this thread already runs');
      expect(reason).toContain('tester 1)');
      expect(reason).toContain('22 belong to other conversations');
      expect(reason).not.toContain('reviewer 1');
    });

    it('holds the thread place of a stopped monitor until its process has ended', async () => {
      fill('lead', MONITOR_CONVERSATION_MAX);
      fill('builder', MONITOR_CONVERSATION_MAX);
      fill('reviewer', MONITOR_CONVERSATION_MAX - 1);
      const stubborn = registry.start({
        owner: { ...owner, caller: 'tester' },
        command: FOREVER,
        description: 'stubborn',
        timeoutMs: 10_000,
      });
      const id = 'id' in stubborn ? stubborn.id : '';
      const gone = new Promise<void>((resolve) => {
        registry.subscribe((event) => {
          if (event.type === 'end' && event.monitor.id === id) {
            resolve();
          }
        });
      });
      expect(registry.stop(owner.runId, id, 'agent', 'tester')).toEqual({
        status: 'stopped',
      });
      expect(oneMore('tester')).toMatchObject({
        status: 'refused',
        reason: expect.stringContaining('this thread already runs'),
      });
      endings[MONITOR_RUN_MAX - 1]?.();
      await gone;
      expect(oneMore('tester').status).toBe('started');
    });
  });

  it('refuses a command the conversation already runs, naming the monitor that runs it', () => {
    registry.start({
      owner,
      command: FOREVER,
      description: 'first watch',
      timeoutMs: 10_000,
    });
    expect(
      registry.start({
        owner,
        command: FOREVER,
        description: 'second watch',
        timeoutMs: 10_000,
      }),
    ).toEqual({
      status: 'refused',
      reason: expect.stringContaining('monitor m1 (first watch) already runs'),
    });
    expect(registry.list(owner.runId).map(({ id }) => id)).toEqual(['m1']);
  });

  it('lets another conversation run the same command, and names only the caller’s own as also running', () => {
    registry.start({
      owner,
      command: FOREVER,
      description: 'mine',
      timeoutMs: 10_000,
    });
    expect(
      registry.start({
        owner: { ...owner, caller: 'other' },
        command: FOREVER,
        description: 'theirs',
        timeoutMs: 10_000,
      }),
    ).toEqual({ status: 'started', id: 'm2', alsoRunning: [] });
    expect(
      registry.start({
        owner,
        command: `${FOREVER} # newer`,
        description: 'newer',
        timeoutMs: 10_000,
      }),
    ).toEqual({
      status: 'started',
      id: 'm3',
      alsoRunning: [{ id: 'm1', description: 'mine' }],
    });
  });

  it('takes the same command again once the running one is being stopped, and no longer counts it as running', async () => {
    registry.start({
      owner,
      command: FOREVER,
      description: 'old',
      timeoutMs: 10_000,
    });
    expect(registry.stillRunning(owner.runId).map(({ id }) => id)).toEqual([
      'm1',
    ]);
    registry.stop(owner.runId, 'm1', 'agent');
    expect(registry.stillRunning(owner.runId)).toEqual([]);
    expect(registry.list(owner.runId).map(({ id }) => id)).toEqual(['m1']);
    expect(
      registry.start({
        owner,
        command: FOREVER,
        description: 'new',
        timeoutMs: 10_000,
      }),
    ).toEqual({ status: 'started', id: 'm2', alsoRunning: [] });
  });

  it('answers still running by conversation', () => {
    registry.start({
      owner,
      command: FOREVER,
      description: 'mine',
      timeoutMs: 10_000,
    });
    registry.start({
      owner: { ...owner, caller: 'other' },
      command: FOREVER,
      description: 'theirs',
      timeoutMs: 10_000,
    });
    expect(
      registry.stillRunning(owner.runId, owner.caller).map(({ id }) => id),
    ).toEqual(['m1']);
    expect(registry.stillRunning(owner.runId).map(({ id }) => id)).toEqual([
      'm1',
      'm2',
    ]);
  });

  it("stops the whole group of a callee's monitor on a user stop, ending stopped and waking it", async () => {
    registry.start({
      owner: { ...owner, caller: 'agent::call-1', conversationId: 'call-1' },
      command: `sh -c '${FOREVER}' & ${FOREVER}`,
      description: 'loop',
      timeoutMs: 10_000,
    });
    const pgid = registry.list(owner.runId)[0]?.pid ?? 0;
    expect(groupAlive(pgid)).toBe(true);
    const ended = endOf(registry);
    expect(registry.stop(owner.runId, 'm1', 'user')).toEqual({
      status: 'stopped',
    });
    const end = await ended;
    expect(end.end).toEqual({ kind: 'stopped', by: 'user' });
    expect(end.wake).toBe(true);
    expect(await groupGone(pgid)).toBe(true);
    expect(registry.stop(owner.runId, 'm1', 'user')).toEqual({
      status: 'ended',
      end: 'stopped by the user',
    });
  });

  it("ends a conversation's own monitor the moment the user stops it, waking nobody and handing over what it printed", async () => {
    const events: MonitorEvent[] = [];
    registry.subscribe((event) => {
      events.push(event);
    });
    registry.start({
      owner,
      // Outlives its Stop: the end must not wait for the process.
      command: `trap '' TERM; echo started; ${FOREVER}`,
      description: 'stubborn',
      timeoutMs: 10_000,
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 600);
    });
    events.length = 0;

    expect(registry.stop(owner.runId, 'm1', 'user')).toEqual({
      status: 'stopped',
    });

    expect(events).toEqual([
      expect.objectContaining({
        type: 'end',
        end: { kind: 'stopped', by: 'user' },
        wake: false,
        stoppedBy: 'user',
      }),
    ]);
    expect(registry.stillRunning(owner.runId)).toEqual([]);
    await registry.settled(owner.runId, 5000);
    expect(events).toHaveLength(1);
  });

  it("answers the user's stop only once its listeners have written it", async () => {
    let written = false;
    registry.subscribe(async (event) => {
      if (event.type === 'end') {
        await new Promise((resolve) => {
          setTimeout(resolve, 50);
        });
        written = true;
      }
    });
    registry.start({
      owner,
      command: FOREVER,
      description: 'loop',
      timeoutMs: 10_000,
    });
    expect(await registry.stopForUser(owner.runId, 'm1')).toBe(true);
    expect(written).toBe(true);
    expect(await registry.stopForUser(owner.runId, 'm1')).toBe(false);
  });

  it('answers a stop of a monitor that ended on its own with how it ended, and refuses an id it never ran', async () => {
    const ended = endOf(registry);
    registry.start({
      owner,
      command: 'exit 3',
      description: 'quick',
      timeoutMs: 10_000,
    });
    await ended;
    expect(registry.stop(owner.runId, 'm1', 'agent', owner.caller)).toEqual({
      status: 'ended',
      end: 'exit code 3',
    });
    expect(registry.stop(owner.runId, 'm1', 'agent', 'someone-else')).toEqual({
      status: 'refused',
      reason: 'no running monitor m1 of yours',
    });
    expect(registry.stop(owner.runId, 'm9', 'agent', owner.caller)).toEqual({
      status: 'refused',
      reason: 'no running monitor m9 of yours',
    });
  });

  it('answers a second stop of a monitor already being stopped as stopping, not as refused', () => {
    registry.start({
      owner,
      command: FOREVER,
      description: 'loop',
      timeoutMs: 10_000,
    });
    expect(registry.stop(owner.runId, 'm1', 'agent', owner.caller)).toEqual({
      status: 'stopped',
    });
    expect(registry.stop(owner.runId, 'm1', 'agent', owner.caller)).toEqual({
      status: 'ended',
      end: 'stopping',
    });
  });

  it("ends silently on the agent's own stop, and refuses another conversation's monitor", async () => {
    registry.start({
      owner,
      command: FOREVER,
      description: 'loop',
      timeoutMs: 10_000,
    });
    expect(registry.stop(owner.runId, 'm1', 'agent', 'someone-else')).toEqual({
      status: 'refused',
      reason: 'no running monitor m1 of yours',
    });
    const ended = endOf(registry);
    registry.stop(owner.runId, 'm1', 'agent', owner.caller);
    const end = await ended;
    expect(end.end).toEqual({ kind: 'stopped' });
    expect(end.wake).toBe(false);
  });

  it('ends timed out at its deadline', async () => {
    const ended = endOf(registry);
    registry.start({
      owner,
      command: FOREVER,
      description: 'loop',
      timeoutMs: 300,
    });
    const end = await ended;
    expect(end.end).toEqual({ kind: 'timeout' });
    expect(end.wake).toBe(true);
  });

  it('ends when its shell exits, ending what it backgrounded rather than waiting on the pipes it holds', async () => {
    const ended = endOf(registry);
    registry.start({
      owner,
      command: 'sleep 600 & echo started',
      description: 'bg',
      timeoutMs: 60_000,
    });
    const pgid = registry.list(owner.runId)[0]?.pid ?? 0;
    const end = await ended;
    // A monitor that waited for the pipes would end at its deadline instead.
    expect(end.end).toEqual({ kind: 'exit', code: 0 });
    expect(await groupGone(pgid)).toBe(true);
  });

  it('kills a backgrounded child that ignores SIGTERM once the shell has exited', async () => {
    const ended = endOf(registry);
    registry.start({
      owner,
      command: `sh -c 'trap "" TERM; while true; do sleep 1; done' & echo started`,
      description: 'stubborn',
      timeoutMs: 60_000,
    });
    const pgid = registry.list(owner.runId)[0]?.pid ?? 0;
    await ended;
    expect(await groupGone(pgid)).toBe(true);
  });

  it('stops a flooding command as flooded and wakes the agent with what it gathered', async () => {
    const ended = endOf(registry);
    registry.start({
      owner,
      command: 'yes flood',
      description: 'noisy',
      timeoutMs: 60_000,
    });
    const end = await ended;
    expect(end.end).toEqual({ kind: 'flooded' });
    expect(end.wake).toBe(true);
    // What it printed before the stop goes out with its end.
    expect(end.batch?.lines[0]).toBe('flood');
    expect(end.stoppedBy).toBeNull();
  });

  /** Run a command to its end and give back every line it printed. */
  async function printed(command: string): Promise<string[]> {
    const lines: string[] = [];
    registry.subscribe((event) => {
      if (event.type === 'batch' || event.type === 'end') {
        lines.push(...(event.batch?.lines ?? []));
      }
    });
    const ended = endOf(registry);
    registry.start({
      owner,
      command,
      description: 'probe',
      timeoutMs: 10_000,
    });
    await ended;
    return lines;
  }

  it("runs a command with the variables of the user's ~/.zshenv, as the agent's own shell does", async () => {
    writeFileSync(
      join(dir, '.zshenv'),
      'export MONITOR_ZSHENV_PROBE=synthetic\n',
    );
    vi.stubEnv('MONITOR_ZSHENV_PROBE', undefined);
    expect(await printed('echo "probe:${MONITOR_ZSHENV_PROBE:+set}"')).toEqual([
      'probe:set',
    ]);
  });

  it("gives a command's built-in kill the kill guard", async () => {
    const uninstall = installChildKillGuard(join(dir, 'kill-guard'));
    try {
      expect(await printed('type kill')).toEqual([
        expect.stringContaining('function'),
      ]);
    } finally {
      uninstall();
    }
  });

  it('reads an unmatched glob and an unquoted variable as sh does, in one file for a path with a space', async () => {
    expect(
      await printed(
        `for f in ${dir}/none*.log; do echo "$f"; done; x="a b"; for i in $x; do echo "<$i>"; done; out="${dir}/p q"; echo kept > $out; cat "$out"`,
      ),
    ).toEqual([`${dir}/none*.log`, '<a>', '<b>', 'kept']);
  });

  const NOISY_ZSHENV = [
    'print -r -- synthetic-startup-out',
    'print -u2 -r -- synthetic-startup-err',
    '',
  ].join('\n');

  it('says nothing about a quiet command whose start-up files print, on either pipe', async () => {
    writeFileSync(join(dir, '.zshenv'), NOISY_ZSHENV);
    const events: MonitorEvent[] = [];
    registry.subscribe((event) => {
      events.push(event);
    });
    registry.start({
      owner,
      command: FOREVER,
      description: 'quiet wait',
      timeoutMs: 10_000,
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 1000);
    });
    expect(events.map((event) => event.type)).toEqual(['start']);
  });

  it("carries only the command's own output past a printing start-up file, kill guard included", async () => {
    writeFileSync(join(dir, '.zshenv'), NOISY_ZSHENV);
    const uninstall = installChildKillGuard(join(dir, 'kill-guard'));
    try {
      expect(await printed('type kill; echo own-err >&2')).toEqual(
        expect.arrayContaining([
          expect.stringContaining('function'),
          'own-err',
        ]),
      );
      expect(await printed('echo only')).toEqual(['only']);
    } finally {
      uninstall();
    }
  });

  it("still delivers the command's own syntax error", async () => {
    writeFileSync(join(dir, '.zshenv'), NOISY_ZSHENV);
    const lines = await printed('if true; then');
    expect(lines).toEqual([expect.stringContaining('parse error')]);
  });

  it('keeps the output when a start-up file defines functions named printf, exec, eval and set', async () => {
    writeFileSync(
      join(dir, '.zshenv'),
      'printf() { echo fn-printf; }\nexec() { echo fn-exec; }\neval() { echo fn-eval; }\nset() { echo fn-set; }\n',
    );
    expect(await printed('echo own')).toEqual(['own']);
  });

  it('reports the raw exit code of a shell a start-up file ends, with none of its output', async () => {
    writeFileSync(join(dir, '.zshenv'), `${NOISY_ZSHENV}exit 7\n`);
    const ended = endOf(registry);
    registry.start({
      owner,
      command: 'echo ran',
      description: 'broken start',
      timeoutMs: 10_000,
    });
    const end = await ended;
    expect(end.end).toEqual({ kind: 'exit', code: 7 });
    expect(end.batch).toBeNull();
  });

  it('wakes nobody with what a start-up background job prints later', async () => {
    writeFileSync(
      join(dir, '.zshenv'),
      '(sleep 0.3; print -r -- late-out; print -u2 -r -- late-err) &\n',
    );
    const events: MonitorEvent[] = [];
    registry.subscribe((event) => {
      events.push(event);
    });
    registry.start({
      owner,
      command: FOREVER,
      description: 'quiet wait',
      timeoutMs: 10_000,
    });
    await new Promise((resolve) => {
      setTimeout(resolve, 1500);
    });
    expect(events.map((event) => event.type)).toEqual(['start']);
  });

  it.each(['exec 1>&2', 'exec 2>&1', 'exec >/dev/null 2>&1'])(
    'loses and mixes nothing after `%s` in a start-up file',
    async (redirect) => {
      writeFileSync(join(dir, '.zshenv'), `${redirect}\n`);
      expect((await printed('echo out; echo err >&2')).sort()).toEqual([
        'err',
        'out',
      ]);
    },
  );

  it("gives the command's own children no descriptor beyond the three usual ones", async () => {
    expect(
      await printed(
        "/bin/sh -c 'echo leaked >&7; echo leaked >&8' 2>/dev/null; echo checked",
      ),
    ).toEqual(['checked']);
  });

  it('never mints an id a previous launch already used in the run', () => {
    registry.noteUsedIds(owner.runId, ['m1', 'm4', 'notes']);
    expect(
      registry.start({
        owner,
        command: 'true',
        description: 'next',
        timeoutMs: 5000,
      }),
    ).toEqual({ status: 'started', id: 'm5', alsoRunning: [] });
  });

  it('refuses new monitors for a moment after the run is torn down', async () => {
    registry.start({
      owner,
      command: FOREVER,
      description: 'loop',
      timeoutMs: 10_000,
    });
    const ended = endOf(registry);
    registry.abortRun(owner.runId);
    expect((await ended).wake).toBe(false);
    expect(
      registry.start({
        owner,
        command: FOREVER,
        description: 'again',
        timeoutMs: 10_000,
      }),
    ).toMatchObject({ status: 'refused' });
    registry.allowRun(owner.runId);
    expect(
      registry.start({
        owner,
        command: FOREVER,
        description: 'again',
        timeoutMs: 10_000,
      }).status,
    ).toBe('started');
  });
});
