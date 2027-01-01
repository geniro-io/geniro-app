import { describe, expect, it, vi } from 'vitest';

import { FakeChild, fakeSpawn } from '../__tests__/fake-child';
import { runHeadlessCli } from '../__tests__/run-headless-cli';
import type { AgentEvent, AgentUsage } from '../adapters/adapter.types';
import { MAX_BUFFERED_LINE_CHARS } from './ndjson-buffer';
import { runCliSession } from './spawn-cli';

const noopMapper = (): AgentEvent[] => [];

describe('runHeadlessCli terminal-event de-duplication', () => {
  it('emits exactly one terminal event when an error fires before a non-zero close', async () => {
    // A child can surface a process-level 'error' (e.g. EPIPE writing stdin,
    // or a spawn-level failure) and THEN node still fires 'close' with a
    // non-zero exit code. Each handler emits its own terminal event but only
    // 'done' is settle-guarded, so the second terminal event leaks through.
    const { spawn, child } = fakeSpawn();
    const events: AgentEvent[] = [];

    const handle = runHeadlessCli({
      command: 'claude',
      args: [],
      cwd: '/proj',
      mapper: noopMapper,
      onEvent: (e) => events.push(e),
      spawn,
    });

    child.emit('error', new Error('write EPIPE'));
    child.emit('close', 1, null);
    await handle.done;

    // After the turn has settled via the 'error' event, no further terminal
    // event may be emitted — the transcript would otherwise record two
    // contradictory terminal items for one turn.
    const terminalEvents = events.filter(
      (e) =>
        e.type === 'error' ||
        e.type === 'turn_complete' ||
        e.type === 'turn_cancelled',
    );
    expect(terminalEvents).toEqual([
      { type: 'error', message: 'claude process error: write EPIPE' },
    ]);
  });

  it('emits only the turn_complete when a success result precedes a non-zero exit', async () => {
    // The CLI printed a successful `result` (mapped to turn_complete) but the
    // process still exited non-zero. At most one terminal event must reach the
    // service — the turn_complete wins; the close-code error is suppressed.
    const { spawn, child } = fakeSpawn();
    const events: AgentEvent[] = [];
    const mapper = (obj: unknown): AgentEvent[] =>
      obj &&
      typeof obj === 'object' &&
      (obj as { type?: string }).type === 'result'
        ? [
            {
              type: 'turn_complete',
              usage: null,
              stopReason: 'end_turn',
              finalText: null,
            },
          ]
        : [];

    const handle = runHeadlessCli({
      command: 'claude',
      args: [],
      cwd: '/proj',
      mapper,
      onEvent: (e) => events.push(e),
      spawn,
    });

    child.stdout.emitData('{"type":"result","is_error":false}\n');
    child.emit('close', 1, null);
    await handle.done;

    const terminal = events.filter(
      (e) =>
        e.type === 'error' ||
        e.type === 'turn_complete' ||
        e.type === 'turn_cancelled',
    );
    expect(terminal).toEqual([
      {
        type: 'turn_complete',
        usage: null,
        stopReason: 'end_turn',
        finalText: null,
      },
    ]);
  });

  it('normalizes a post-cancel error terminal to turn_cancelled', async () => {
    // On Stop the CLI reacts to the SIGTERM by printing an is_error result
    // (or exiting non-zero) BEFORE the signal-kill close — that error would
    // win the one-terminal race and record a fake failure for a deliberate
    // user cancel. After cancel(), an error terminal must read as cancelled.
    const { spawn, child } = fakeSpawn();
    const events: AgentEvent[] = [];
    const mapper = (obj: unknown): AgentEvent[] =>
      obj &&
      typeof obj === 'object' &&
      (obj as { type?: string }).type === 'result'
        ? [{ type: 'error', message: 'claude run failed' }]
        : [];

    const handle = runHeadlessCli({
      command: 'claude',
      args: [],
      cwd: '/proj',
      mapper,
      onEvent: (e) => events.push(e),
      spawn,
    });

    handle.cancel();
    child.stdout.emitData('{"type":"result","is_error":true}\n');
    child.emit('close', 143, null);
    await handle.done;

    const terminal = events.filter(
      (e) =>
        e.type === 'error' ||
        e.type === 'turn_complete' ||
        e.type === 'turn_cancelled',
    );
    expect(terminal).toEqual([{ type: 'turn_cancelled' }]);
  });

  it('keeps what a STOPPED turn spent on its cancellation', async () => {
    // The CLI's result line says what the stopped turn cost, and its own
    // per-session ledger moves past it as it is read — so the cancellation is
    // the only row that can carry the money. Rewritten to a bare
    // `turn_cancelled`, the spend would be gone from every total.
    const { spawn, child } = fakeSpawn();
    const events: AgentEvent[] = [];
    // Only the figure under test; the rest of the shape is irrelevant here.
    const usage = { costUsd: 3.5, outputTokens: 20 } as AgentUsage;
    const mapper = (obj: unknown): AgentEvent[] =>
      obj &&
      typeof obj === 'object' &&
      (obj as { type?: string }).type === 'result'
        ? [{ type: 'error', message: 'aborted', usage }]
        : [];

    const handle = runHeadlessCli({
      command: 'claude',
      args: [],
      cwd: '/proj',
      mapper,
      onEvent: (e) => events.push(e),
      spawn,
    });

    handle.cancel();
    child.stdout.emitData('{"type":"result","is_error":true}\n');
    child.emit('close', 143, null);
    await handle.done;

    expect(events.filter((e) => e.type === 'turn_cancelled')).toEqual([
      { type: 'turn_cancelled', usage },
    ]);
  });

  it('a genuine turn_complete that raced the cancel still wins over the kill', async () => {
    // The turn REALLY finished — the result line was already on the wire when
    // the user hit Stop. The completed outcome (and its usage) must survive;
    // only errors are rewritten by a pending cancel.
    const { spawn, child } = fakeSpawn();
    const events: AgentEvent[] = [];
    const mapper = (obj: unknown): AgentEvent[] =>
      obj &&
      typeof obj === 'object' &&
      (obj as { type?: string }).type === 'result'
        ? [
            {
              type: 'turn_complete',
              usage: null,
              stopReason: 'end_turn',
              finalText: null,
            },
          ]
        : [];

    const handle = runHeadlessCli({
      command: 'claude',
      args: [],
      cwd: '/proj',
      mapper,
      onEvent: (e) => events.push(e),
      spawn,
    });

    handle.cancel();
    child.stdout.emitData('{"type":"result","is_error":false}\n');
    child.emit('close', 0, 'SIGTERM');
    await handle.done;

    const terminal = events.filter(
      (e) =>
        e.type === 'error' ||
        e.type === 'turn_complete' ||
        e.type === 'turn_cancelled',
    );
    expect(terminal).toEqual([
      {
        type: 'turn_complete',
        usage: null,
        stopReason: 'end_turn',
        finalText: null,
      },
    ]);
  });

  it('surfaces a synchronous stdin-write throw as a failed-to-write error event and settles', async () => {
    // A child whose stdin is already closed/destroyed (e.g. an unauthenticated
    // CLI that exited before we wrote) makes stdin.write throw synchronously.
    // The module promises a single settle point and that 'done' never rejects,
    // so the failure must surface as an error EVENT on a returned handle whose
    // done resolves — a regression that merely swallows the throw without
    // settling would wedge the turn forever.
    const { spawn, child } = fakeSpawn();
    child.stdin.write = (): boolean => {
      throw new Error('write EPIPE');
    };
    const events: AgentEvent[] = [];

    const handle = runHeadlessCli({
      command: 'claude',
      args: [],
      cwd: '/proj',
      stdinPayload: '{"type":"user"}\n',
      mapper: noopMapper,
      onEvent: (e) => events.push(e),
      spawn,
    });

    expect(events).toEqual([
      { type: 'error', message: 'failed to write claude stdin: write EPIPE' },
    ]);
    await handle.done; // settled — a wedged turn would time the test out
  });
});

describe('runHeadlessCli process-group cancellation', () => {
  it('signals the whole process group on cancel and escalates to SIGKILL', async () => {
    // The child is spawned `detached` (a group leader), so cancel must signal the
    // GROUP (`process.kill(-pid)`) to reap the tool/MCP grandchildren a coding
    // agent forks — a single-PID kill would orphan them — and force-kill the
    // group if SIGTERM doesn't land within the grace window.
    vi.useFakeTimers();
    const killSpy = vi.spyOn(process, 'kill').mockReturnValue(true);
    try {
      const { spawn, child } = fakeSpawn(new FakeChild(4242));

      const handle = runHeadlessCli({
        command: 'claude',
        args: [],
        cwd: '/proj',
        mapper: noopMapper,
        onEvent: () => {},
        spawn,
      });

      handle.cancel();
      expect(killSpy).toHaveBeenCalledWith(-4242, 'SIGTERM');

      // Still alive after the grace window → escalate to a group SIGKILL.
      vi.advanceTimersByTime(2000);
      expect(killSpy).toHaveBeenCalledWith(-4242, 'SIGKILL');

      child.emit('close', null, 'SIGKILL');
      await handle.done;
    } finally {
      killSpy.mockRestore();
      vi.useRealTimers();
    }
  });
});

describe('runHeadlessCli stream edge cases', () => {
  it('flushes a final stdout line with no trailing newline on close', async () => {
    const { spawn, child } = fakeSpawn();
    const events: AgentEvent[] = [];
    const mapper = (obj: unknown): AgentEvent[] =>
      obj &&
      typeof obj === 'object' &&
      (obj as { type?: string }).type === 'result'
        ? [
            {
              type: 'turn_complete',
              usage: null,
              stopReason: 'end_turn',
              finalText: null,
            },
          ]
        : [];

    const handle = runHeadlessCli({
      command: 'claude',
      args: [],
      cwd: '/proj',
      mapper,
      onEvent: (e) => events.push(e),
      spawn,
    });

    // Final result line arrives with NO trailing newline — the buffer must flush
    // it on close rather than dropping the turn's terminal event.
    child.stdout.emitData('{"type":"result","is_error":false}');
    child.emit('close', 0, null);
    await handle.done;

    expect(events).toEqual([
      {
        type: 'turn_complete',
        usage: null,
        stopReason: 'end_turn',
        finalText: null,
      },
    ]);
  });

  it('surfaces an async stdin error (EPIPE) as a terminal error and settles', async () => {
    const { spawn, child } = fakeSpawn();
    const events: AgentEvent[] = [];
    const handle = runHeadlessCli({
      command: 'claude',
      args: [],
      cwd: '/proj',
      stdinPayload: '{"type":"user"}\n',
      mapper: noopMapper,
      onEvent: (e) => events.push(e),
      spawn,
    });

    child.stdin.emit('error', new Error('write EPIPE'));
    await handle.done;

    expect(events).toEqual([
      { type: 'error', message: 'claude stdin error: write EPIPE' },
    ]);
  });

  it('ignores a stdin error after the terminal event and still waits for close', async () => {
    // After the terminal event the turn is already decided — the late EPIPE
    // from closing a kept-open stdin as the child exits must neither add a
    // second terminal event nor settle `done` early: settling before `close`
    // would skip the final buffer flush and resolve before stdout drains.
    const { spawn, child } = fakeSpawn();
    const events: AgentEvent[] = [];
    const mapper = (obj: unknown): AgentEvent[] =>
      obj &&
      typeof obj === 'object' &&
      (obj as { type?: string }).type === 'result'
        ? [
            {
              type: 'turn_complete',
              usage: null,
              stopReason: 'end_turn',
              finalText: null,
            },
          ]
        : [];

    const handle = runHeadlessCli({
      command: 'claude',
      args: [],
      cwd: '/proj',
      stdinPayload: '{"type":"user"}\n',
      keepStdinOpen: true,
      mapper,
      onEvent: (e) => events.push(e),
      spawn,
    });

    child.stdout.emitData('{"type":"result"}\n'); // terminal decided
    child.stdin.emit('error', new Error('write EPIPE')); // late EPIPE

    let settled = false;
    void handle.done.then(() => {
      settled = true;
    });
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
    expect(settled).toBe(false); // done still waits for close

    child.emit('close', 0, null);
    await handle.done;

    // Exactly one terminal event — the late stdin error emitted nothing.
    expect(events).toEqual([
      {
        type: 'turn_complete',
        usage: null,
        stopReason: 'end_turn',
        finalText: null,
      },
    ]);
  });
});

describe('runHeadlessCli — a one-turn CLI that ignores stdin EOF', () => {
  /** A mapper turning the CLI's result line into the terminal event. */
  const resultMapper = (obj: unknown): AgentEvent[] =>
    typeof obj === 'object' && (obj as { type?: string }).type === 'result'
      ? [
          {
            type: 'turn_complete',
            usage: null,
            stopReason: 'end_turn',
            finalText: null,
          },
        ]
      : [];

  it('terminates the group when the turn ends and the process lives on', async () => {
    // `cursor-agent acp` does not exit when its stdin closes, so closing stdin
    // was an unanswered request: the turn stayed open (its `done` waits for the
    // process), the run's registry slot was never released, and every later
    // message in that chat answered RUN_BUSY while the composer spun. Measured
    // on the real CLI: alive at 163MB more than three minutes after `end_turn`.
    vi.useFakeTimers();
    try {
      const { spawn, child } = fakeSpawn();
      const events: AgentEvent[] = [];
      const handle = runHeadlessCli({
        command: 'cursor-agent',
        args: ['acp'],
        cwd: '/proj',
        keepStdinOpen: true,
        mapper: resultMapper,
        onEvent: (e) => events.push(e),
        spawn,
      });

      child.stdout.emitData('{"type":"result"}\n');
      // Stdin is closed first, and on its own that is all that used to happen.
      expect(child.stdin.ended).toBe(true);
      expect(child.kills).toBe(0);

      vi.advanceTimersByTime(2000);
      expect(child.kills).toBe(1);

      // The turn still settles on the process ENDING, so the guarantee that
      // `done` implies drained stdout is unchanged — the kill is what makes that
      // moment arrive at all.
      child.emit('close', 0, 'SIGTERM');
      await handle.done;
      expect(events).toEqual([
        {
          type: 'turn_complete',
          usage: null,
          stopReason: 'end_turn',
          finalText: null,
        },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never touches a CLI that exits on its own', async () => {
    // claude does end with its turn, and it must keep settling on a CLEAN exit
    // rather than being signalled a beat later — a SIGTERM there would turn an
    // ordinary turn into a killed one and could truncate trailing stdout.
    vi.useFakeTimers();
    try {
      const { spawn, child } = fakeSpawn();
      const handle = runHeadlessCli({
        command: 'claude',
        args: [],
        cwd: '/proj',
        keepStdinOpen: true,
        mapper: resultMapper,
        onEvent: () => {},
        spawn,
      });

      child.stdout.emitData('{"type":"result"}\n');
      child.emit('close', 0, null);
      await handle.done;

      vi.advanceTimersByTime(10_000);
      expect(child.kills).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a stream line too long to read', () => {
  it('is handed to the driver, whose answer reaches the turn, and is logged with its length', () => {
    const { spawn, child } = fakeSpawn();
    const events: AgentEvent[] = [];
    const warn = vi.fn();
    const onDroppedLine = vi.fn(
      (prefix: string, length: number): AgentEvent[] => [
        { type: 'error', message: `dropped ${prefix.slice(0, 8)} ${length}` },
      ],
    );
    const session = runCliSession({
      command: 'codex',
      args: [],
      cwd: '/proj',
      stdinLifetime: 'session',
      mapper: noopMapper,
      onDroppedLine,
      spawn,
      logger: { warn },
      listProcessGroups: () => Promise.resolve(null),
    });
    session.startTurn({ onEvent: (e) => events.push(e) });

    const line = `{"id":2,"result":"${'x'.repeat(MAX_BUFFERED_LINE_CHARS)}"}`;
    child.stdout.emitData(line.slice(0, 1000));
    child.stdout.emitData(line.slice(1000));
    expect(onDroppedLine).not.toHaveBeenCalled();
    child.stdout.emitData('\n');

    expect(onDroppedLine).toHaveBeenCalledTimes(1);
    expect(onDroppedLine.mock.calls[0]![1]).toBe(line.length);
    expect(events).toContainEqual({
      type: 'error',
      message: `dropped {"id":2, ${line.length}`,
    });
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        `skipped a stream line of ${line.length} characters`,
      ),
    );
    expect(warn).not.toHaveBeenCalledWith(
      expect.stringContaining('skipped unparseable stream line'),
    );
  });
});

describe('runHeadlessCli spawn failure', () => {
  it('a throwing spawn yields a failed-to-spawn error event, a resolved done, and an inert cancel', async () => {
    // The spawn call itself can throw synchronously (EACCES, a bad binary
    // path). The settle contract still holds: the failure is an error EVENT,
    // `done` resolves, and the returned handle's cancel is a safe no-op —
    // there is no child to kill.
    const events: AgentEvent[] = [];

    const handle = runHeadlessCli({
      command: 'claude',
      args: [],
      cwd: '/proj',
      mapper: noopMapper,
      onEvent: (e) => events.push(e),
      spawn: () => {
        throw new Error('EACCES');
      },
    });

    expect(events).toEqual([
      { type: 'error', message: 'failed to spawn claude: EACCES' },
    ]);
    await handle.done; // resolves — done never rejects

    expect(() => handle.cancel()).not.toThrow();
    // The no-op cancel emitted nothing further — still exactly one terminal.
    expect(events).toEqual([
      { type: 'error', message: 'failed to spawn claude: EACCES' },
    ]);
    expect(handle.respondApproval('req-1', true)).toBe(false);
  });
});

describe('a session refused before it spawns', () => {
  it('starts no process and ends its first turn with the refusal, alone', async () => {
    const spawn = vi.fn();
    const events: AgentEvent[] = [];
    const session = runCliSession({
      command: 'cursor-agent',
      args: ['acp'],
      cwd: '/proj',
      stdinLifetime: 'session',
      mapper: noopMapper,
      refusal: 'switched to another CLI',
      spawn,
    });

    const handle = session.startTurn({ onEvent: (e) => events.push(e) });
    await handle?.done;

    expect(spawn).not.toHaveBeenCalled();
    expect(events).toEqual([
      { type: 'error', message: 'switched to another CLI' },
    ]);
    expect(session.alive).toBe(false);
    expect(session.startTurn({ onEvent: (e) => events.push(e) })).toBeNull();
  });
});

describe('approval seam edges', () => {
  it('answers before the terminal event, refuses after it', () => {
    const { spawn, child } = fakeSpawn();
    const handle = runHeadlessCli({
      command: 'x',
      args: [],
      cwd: '/tmp',
      spawn,
      keepStdinOpen: true,
      buildApprovalResponse: (id, allow) => `${id}:${allow}\n`,
      mapper: (obj) =>
        (obj as { type?: string }).type === 'result'
          ? [
              {
                type: 'turn_complete',
                usage: null,
                stopReason: null,
                finalText: null,
              },
            ]
          : [],
      onEvent: () => {},
    });

    expect(handle.respondApproval('req-1', true)).toBe(true);
    expect(child.stdin.written).toContain('req-1:true');

    child.stdout.emitData('{"type":"result"}\n');
    const before = child.stdin.written;
    expect(handle.respondApproval('req-2', false)).toBe(false);
    expect(child.stdin.written).toBe(before);
  });

  it('respondApproval is a no-op false without a buildApprovalResponse encoder', () => {
    const { spawn: spawnFn, child } = fakeSpawn();
    const handle = runHeadlessCli({
      command: 'x',
      args: [],
      cwd: '/tmp',
      spawn: spawnFn,
      mapper: () => [],
      onEvent: () => {},
    });
    expect(handle.respondApproval('req-1', true)).toBe(false);
    expect(child.stdin.written).toBe('');
  });
});

describe('runHeadlessCli onStdinReady', () => {
  it('hands a client-initiated protocol its stdin writer before any stdout is parsed', () => {
    const { spawn, child } = fakeSpawn();
    const seenAtOpen: string[] = [];

    runHeadlessCli({
      command: 'cursor-agent',
      args: ['acp'],
      cwd: '/proj',
      keepStdinOpen: true,
      mapper: noopMapper,
      onStdinReady: ({ write }) => {
        // The opening frame must be queued before the child can answer it —
        // observing the stdout so far proves nothing has been read yet.
        seenAtOpen.push(
          child.stdout.listenerCount('data') > 0 ? 'wired' : 'unwired',
        );
        write('{"method":"initialize"}\n');
      },
      onEvent: () => {},
      spawn,
    });

    expect(seenAtOpen).toEqual(['wired']);
    expect(child.stdin.written).toBe('{"method":"initialize"}\n');
  });

  it('emits a driver event through the same one-terminal gate as the mapper', async () => {
    const { spawn, child } = fakeSpawn();
    const events: AgentEvent[] = [];

    const handle = runHeadlessCli({
      command: 'cursor-agent',
      args: ['acp'],
      cwd: '/proj',
      keepStdinOpen: true,
      mapper: noopMapper,
      onStdinReady: ({ emit }) =>
        emit({ type: 'error', message: 'stdin gone' }),
      onEvent: (event) => events.push(event),
      spawn,
    });
    // A second terminal event from the child must not double-record the turn.
    child.emit('close', 1, null);
    await handle.done;

    expect(events).toEqual([{ type: 'error', message: 'stdin gone' }]);
  });

  it('refuses writes once the turn has settled', async () => {
    const { spawn, child } = fakeSpawn();
    // Held on an object, not a `let`: TypeScript keeps a local's
    // initializer narrowing through a callback it cannot see run, so a plain
    // `let write = null` reads as `null` at every use below.
    const stdin: { write: ((payload: string) => boolean) | null } = {
      write: null,
    };

    const handle = runHeadlessCli({
      command: 'cursor-agent',
      args: ['acp'],
      cwd: '/proj',
      keepStdinOpen: true,
      mapper: noopMapper,
      onStdinReady: (io) => {
        stdin.write = io.write;
      },
      onEvent: () => {},
      spawn,
    });
    expect(stdin.write?.('{"a":1}\n')).toBe(true);
    child.emit('close', 0, null);
    await handle.done;

    const before = child.stdin.written;
    expect(stdin.write?.('{"b":2}\n')).toBe(false);
    expect(child.stdin.written).toBe(before);
  });
});

describe('runHeadlessCli exit backstop', () => {
  // The reported defect: a finished turn that spins forever. `close` waits for
  // every piped stdio fd to lose its last writer, and an MCP grandchild that
  // outlives the CLI holds them open — so the process is gone, the turn is
  // over, and `done` never resolves. With it, the run row stays `running`, the
  // registry slot is never released (every later send answers RUN_BUSY) and the
  // composer's spinner runs on.
  it('settles a turn whose `close` never arrives because a grandchild holds the pipes', async () => {
    vi.useFakeTimers();
    try {
      const { spawn, child } = fakeSpawn();
      const events: AgentEvent[] = [];
      const handle = runHeadlessCli({
        command: 'claude',
        args: [],
        cwd: '/proj',
        mapper: noopMapper,
        onEvent: (e) => events.push(e),
        spawn,
      });

      let settled = false;
      void handle.done.then(() => {
        settled = true;
      });

      // The CLI is gone. `close` is deliberately never emitted.
      child.emit('exit', 1, null);
      expect(settled).toBe(false);

      await vi.advanceTimersByTimeAsync(5000);
      expect(settled).toBe(true);
      expect(events).toEqual([
        {
          type: 'error',
          message: 'claude exited with code 1',
          detail: { exitCode: 1 },
        },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('flushes buffered stdout before settling from the exit backstop', async () => {
    // Settling without the flush would drop whatever the CLI printed on its way
    // out — the very lines that say what the turn did.
    vi.useFakeTimers();
    try {
      const { spawn, child } = fakeSpawn();
      const events: AgentEvent[] = [];
      const handle = runHeadlessCli({
        command: 'claude',
        args: [],
        cwd: '/proj',
        mapper: (obj) =>
          (obj as { type?: string }).type === 'result'
            ? [
                {
                  type: 'turn_complete',
                  usage: null,
                  stopReason: 'end_turn',
                  finalText: null,
                  sessionId: null,
                },
              ]
            : [],
        onEvent: (e) => events.push(e),
        spawn,
      });

      // No trailing newline: the line sits in the NdjsonBuffer until a flush.
      child.stdout.emitData('{"type":"result"}');
      child.emit('exit', 0, null);
      await vi.advanceTimersByTimeAsync(5000);
      await handle.done;

      expect(events).toEqual([
        {
          type: 'turn_complete',
          usage: null,
          stopReason: 'end_turn',
          finalText: null,
          sessionId: null,
        },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lets `close` win when it does arrive — the backstop never doubles a terminal event', async () => {
    vi.useFakeTimers();
    try {
      const { spawn, child } = fakeSpawn();
      const events: AgentEvent[] = [];
      const handle = runHeadlessCli({
        command: 'claude',
        args: [],
        cwd: '/proj',
        mapper: noopMapper,
        onEvent: (e) => events.push(e),
        spawn,
      });

      // The ordinary ordering: exit, then close a moment later.
      child.emit('exit', 1, null);
      child.emit('close', 1, null);
      await handle.done;
      await vi.advanceTimersByTimeAsync(5000);

      expect(events).toEqual([
        {
          type: 'error',
          message: 'claude exited with code 1',
          detail: { exitCode: 1 },
        },
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does NOT signal the process group on exit — the user’s MCP servers and their browser outlive the turn', async () => {
    // Reaping here would SIGKILL the group the CLI led, which holds the user's
    // own MCP servers; a browser one of them drives dies with the CDP pipe.
    // A stray grandchild costs memory, and the child journal's next-boot reaper
    // already owns that.
    vi.useFakeTimers();
    try {
      const { spawn, child } = fakeSpawn();
      const handle = runHeadlessCli({
        command: 'claude',
        args: [],
        cwd: '/proj',
        mapper: noopMapper,
        onEvent: () => {},
        spawn,
      });

      child.emit('exit', 0, null);
      await vi.advanceTimersByTimeAsync(5000);
      await handle.done;

      expect(child.kills).toBe(0);
      expect(child.killSignal).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
