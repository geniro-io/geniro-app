import { realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { FakeChild, fakeSpawn } from '../../__tests__/fake-child';
import type { SpawnFn } from '../../utils/spawn-cli';
import type { AgentEvent, AgentTurnInput } from '../adapter.types';
import { ClaudeAdapter } from './claude.adapter';
import {
  CLAUDE_BROWSER_TOOLS_OPTION,
  CLAUDE_MCP_READY_POLL_MS,
  CLAUDE_STOP_CLOSE_GRACE_MS,
} from './claude.const';

/** A real chat turn: a mode is what keeps stdin — and so the session — open. */
const CHAT: AgentTurnInput = {
  prompt: 'first',
  cwd: '/proj',
  approvalMode: 'ask',
  allowUserQuestions: true,
};

/**
 * The CLI's `result` line — what ends a TURN without ending the CLI. Carries a
 * `stop_reason`: the mapper drops a result describing no work at all, so a
 * barer line would silently never end the turn.
 */
const RESULT_LINE =
  '{"type":"result","is_error":false,"result":"ok","stop_reason":"end_turn"}\n';

function endTurn(child: FakeChild): void {
  child.stdout.emitData(RESULT_LINE);
}

/** Everything written to stdin after the first `n` bytes. */
function after(child: FakeChild, n: number): string {
  return child.stdin.written.slice(n);
}

describe('a run-scoped claude session', () => {
  it('runs a second turn on the same process, writing the next prompt as a user line', async () => {
    // Probe-verified on 2.1.223: two user messages on one still-open stdin
    // produced two `result` lines under ONE session_id, and the process exited
    // only when stdin was closed. That is what keeps the run's MCP servers —
    // and a browser one of them owns — booted once instead of once per message.
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(CHAT, {
      runScoped: true,
    });

    const first = session.startTurn(CHAT, () => {});
    expect(first).not.toBeNull();
    const openingBytes = child.stdin.written.length;
    endTurn(child);
    await first?.done;

    expect(child.stdin.ended).toBe(false);
    expect(session.idle).toBe(true);

    const second = session.startTurn({ ...CHAT, prompt: 'second' }, () => {});
    expect(second).not.toBeNull();
    expect(JSON.parse(after(child, openingBytes))).toEqual({
      type: 'user',
      message: { role: 'user', content: [{ type: 'text', text: 'second' }] },
    });
    // One spawn, two turns — the whole claim, asserted on the process itself.
    expect(child.kills).toBe(0);
  });

  it('names each of the user’s messages on its line, which the transcript keeps', async () => {
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(CHAT, { runScoped: true });
    const first = session.startTurn({ ...CHAT, messageId: 'row-1' }, () => {});
    endTurn(child);
    await first?.done;
    session.startTurn({ ...CHAT, messageId: 'row-2' }, () => {});

    expect(
      child.stdin.written
        .trim()
        .split('\n')
        .map((sent) => (JSON.parse(sent) as { uuid?: string }).uuid),
    ).toEqual(['row-1', 'row-2']);
  });

  it('names the plugins its process loaded, as the latest init listed them', async () => {
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(CHAT, { runScoped: true });
    const init = (plugins?: unknown[]): void =>
      child.stdout.emitData(
        `${JSON.stringify({ type: 'system', subtype: 'init', session_id: 's1', plugins })}\n`,
      );
    session.startTurn(CHAT, () => {});
    expect(session.loadedHooks).toBeNull();

    init([{ name: 'guard', source: 'guard@market', path: '/p/guard' }]);
    expect(session.loadedHooks?.plugins).toEqual([
      { key: 'guard@market', installPath: '/p/guard', hooks: null },
    ]);

    init();
    expect(session.loadedHooks?.plugins).toEqual([
      { key: 'guard@market', installPath: '/p/guard', hooks: null },
    ]);
  });

  it('refuses a turn whose argv would differ, so the caller spawns afresh', async () => {
    // A model, folder or plugin directory change is baked into argv at spawn.
    // Serving it on the running process would silently run the turn under the
    // OLD flags while the UI showed the new ones.
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(CHAT, {
      runScoped: true,
    });

    const first = session.startTurn(CHAT, () => {});
    endTurn(child);
    await first?.done;

    expect(session.startTurn({ ...CHAT, model: 'opus' }, () => {})).toBeNull();
    // …while the same argv still is served.
    expect(session.startTurn(CHAT, () => {})).not.toBeNull();
  });

  it('refuses a turn whose browser-tools switch differs, so the caller spawns afresh', async () => {
    // The switch sets an env var at spawn, and the Chrome tools a process loads
    // follow it: a process spawned under one value cannot serve a turn that
    // switched it, or the turn would run on the old tools while the switch
    // reads the new one.
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(CHAT, {
      runScoped: true,
    });

    const first = session.startTurn(CHAT, () => {});
    endTurn(child);
    await first?.done;

    expect(
      session.startTurn(
        { ...CHAT, agentOptions: { [CLAUDE_BROWSER_TOOLS_OPTION]: false } },
        () => {},
      ),
    ).toBeNull();
    // …while the same switch still is served.
    expect(
      session.startTurn(
        { ...CHAT, agentOptions: { [CLAUDE_BROWSER_TOOLS_OPTION]: true } },
        () => {},
      ),
    ).not.toBeNull();
  });

  it('refuses a turn that must load no MCP servers on a process that loaded them', async () => {
    // `isolateMcpServers` is argv — `--mcp-config {} --strict-mcp-config`, and
    // `buildArgs` returns early on it. Serving such a turn on a process spawned
    // without those flags runs it against every server the folder defines,
    // which is the whole cost the field exists to avoid; the reverse is worse
    // still, an ordinary turn silently running with NO MCP servers while the
    // panel lists them. Either way the process cannot serve both.
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(CHAT, {
      runScoped: true,
    });

    const first = session.startTurn(CHAT, () => {});
    endTurn(child);
    await first?.done;

    expect(
      session.startTurn({ ...CHAT, isolateMcpServers: true }, () => {}),
    ).toBeNull();
    // …while the argv it WAS spawned with is still served, so the refusal is
    // about the flag and not about the session being spent.
    expect(session.startTurn(CHAT, () => {})).not.toBeNull();
  });

  it('does not resume mid-session, since the process already holds the session', async () => {
    // `resumeSessionId` is deliberately outside the session key: a continued
    // turn must not re-resume, and keying on it would make every second turn
    // look like a different process and respawn.
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(CHAT, {
      runScoped: true,
    });

    const first = session.startTurn(CHAT, () => {});
    endTurn(child);
    await first?.done;

    expect(
      session.startTurn({ ...CHAT, resumeSessionId: 'abc' }, () => {}),
    ).not.toBeNull();
  });

  it('DELIVERS an approval-mode change to the running process, ahead of the prompt', async () => {
    // `approvalMode` is outside the key too, but for a different reason than
    // resume: a live claude CAN be re-moded (`set_permission_mode`), so a
    // change is applied to the process instead of costing a fresh boot of
    // every MCP server.
    //
    // Accepting the turn is NOT the claim — the mode is baked into argv at
    // spawn, so a turn that is merely accepted runs under the PREVIOUS mode.
    // The bytes are the claim: without them a chat switched back to `ask`
    // between turns goes on editing files with no permission request, while
    // the chip and the persisted run row both read `ask`.
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(CHAT, {
      runScoped: true,
    });

    const first = session.startTurn(CHAT, () => {});
    endTurn(child);
    await first?.done;
    const openingBytes = child.stdin.written.length;

    expect(
      session.startTurn({ ...CHAT, approvalMode: 'plan' }, () => {}),
    ).not.toBeNull();

    const [modeLine, promptLine] = after(child, openingBytes)
      .trim()
      .split('\n');
    expect(JSON.parse(modeLine!)).toEqual({
      type: 'control_request',
      request_id: 'geniro-set_permission_mode',
      request: { subtype: 'set_permission_mode', mode: 'plan' },
    });
    // Strictly BEFORE the prompt it has to govern — a mode arriving after the
    // user line would leave that turn running under the old posture.
    expect(JSON.parse(promptLine!).type).toBe('user');
  });

  it('re-sends a mode only when it actually changed', async () => {
    // The delivered mode becomes the new baseline. Without that, every later
    // turn would re-send a `set_permission_mode` the process is already in.
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(CHAT, {
      runScoped: true,
    });

    const first = session.startTurn(CHAT, () => {});
    endTurn(child);
    await first?.done;

    const second = session.startTurn(
      { ...CHAT, approvalMode: 'plan' },
      () => {},
    );
    endTurn(child);
    await second?.done;
    const afterSecond = child.stdin.written.length;

    session.startTurn(
      { ...CHAT, approvalMode: 'plan', prompt: 'third' },
      () => {},
    );

    expect(after(child, afterSecond)).not.toContain('set_permission_mode');
  });

  it('refuses a turn that drops the mode entirely, rather than keeping the old one', async () => {
    // "No mode at all" is the CLI's own default, and no message asks a running
    // process to go back to it. Replacing the refusal with an empty mode line
    // compiles and keeps the rest of the suite green — while silently running
    // the turn under the PREVIOUS posture, which is the whole failure this
    // machinery exists to prevent.
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(CHAT, {
      runScoped: true,
    });

    const first = session.startTurn(CHAT, () => {});
    endTurn(child);
    await first?.done;

    expect(
      session.startTurn({ ...CHAT, approvalMode: undefined }, () => {}),
    ).toBeNull();
  });

  it('keeps an auto turn’s process for the next turn, as every user-facing turn’s', async () => {
    // Probed on 2.1.295: one --dangerously-skip-permissions process with its
    // stdin held open answered two user lines under one session id. Kept, the
    // turn is held while its background sub-agents run — the one-shot process
    // an auto team member used to get settled on its launching result.
    const AUTO: AgentTurnInput = {
      prompt: 'first',
      cwd: '/proj',
      approvalMode: 'auto',
    };
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(AUTO, {
      runScoped: true,
    });

    const first = session.startTurn(AUTO, () => {});
    expect(child.stdin.ended).toBe(false);
    endTurn(child);
    await first?.done;

    expect(
      session.startTurn({ ...AUTO, prompt: 'second' }, () => {}),
    ).not.toBeNull();
  });

  it('serves an auto turn on a fresh spawn after a turn on the dialogue', async () => {
    // The reverse switch: `auto` without questions spawns under
    // --dangerously-skip-permissions, which argv decides and no message can
    // turn a dialogue process into.
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(CHAT, {
      runScoped: true,
    });

    const first = session.startTurn(CHAT, () => {});
    endTurn(child);
    await first?.done;
    const written = child.stdin.written.length;

    expect(
      session.startTurn(
        {
          ...CHAT,
          approvalMode: 'auto',
          allowUserQuestions: false,
          prompt: 'second',
        },
        () => {},
      ),
    ).toBeNull();
    expect(after(child, written)).toBe('');
  });

  it('serves a turn in another mode on a fresh spawn, never by re-moding an auto process', async () => {
    // Spawned under --dangerously-skip-permissions, the process has no prompt
    // tool: a `set_permission_mode` into `ask` would be accepted and gate
    // nothing, running the turn un-gated under a chip that reads `ask`.
    const AUTO: AgentTurnInput = {
      prompt: 'first',
      cwd: '/proj',
      approvalMode: 'auto',
    };
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(AUTO, {
      runScoped: true,
    });

    const first = session.startTurn(AUTO, () => {});
    endTurn(child);
    await first?.done;
    const written = child.stdin.written.length;

    expect(
      session.startTurn(
        { ...AUTO, approvalMode: 'ask', prompt: 'second' },
        () => {},
      ),
    ).toBeNull();
    expect(after(child, written)).toBe('');
  });

  it('stops a turn in protocol, leaving the process and its MCP servers alive', async () => {
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(CHAT, {
      runScoped: true,
    });
    const handle = session.startTurn(CHAT, () => {});
    const openingBytes = child.stdin.written.length;

    handle?.cancel();

    expect(JSON.parse(after(child, openingBytes))).toEqual({
      type: 'control_request',
      request_id: 'geniro-interrupt',
      request: { subtype: 'interrupt' },
    });
    expect(child.kills).toBe(0);
    expect(session.alive).toBe(true);
  });

  it('stops a kept auto turn in protocol too, rather than killing its process', () => {
    // A team member in `auto` holds no dialogue but now keeps its process;
    // killing it on Stop would take its MCP servers and sub-agents with it.
    const AUTO: AgentTurnInput = {
      prompt: 'first',
      cwd: '/proj',
      approvalMode: 'auto',
    };
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(AUTO, {
      runScoped: true,
    });
    const handle = session.startTurn(AUTO, () => {});
    const openingBytes = child.stdin.written.length;

    handle?.cancel();

    expect(JSON.parse(after(child, openingBytes))).toEqual({
      type: 'control_request',
      request_id: 'geniro-interrupt',
      request: { subtype: 'interrupt' },
    });
    expect(child.kills).toBe(0);
  });

  it('kills the process group on close — nothing else ever will', () => {
    // A run-scoped process outlives every turn by design, so the session holder
    // owning `close()` is the ONLY thing standing between a finished run and a
    // CLI that runs until reboot.
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(CHAT, {
      runScoped: true,
    });
    session.startTurn(CHAT, () => {});

    session.close();

    expect(child.kills).toBe(1);
    expect(child.killSignal).toBe('SIGTERM');
  });
});

describe('a session the caller did not ask to keep', () => {
  it('closes stdin on the terminal event and serves no second turn', async () => {
    // The one-shot form behind `start()`. `canHostSession` says claude CAN be
    // kept; only a caller with a run to keep it FOR says it should be. A caller
    // with nowhere to store the session would otherwise leak one process per
    // turn, since nothing but `close()` ends a run-scoped one.
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession(CHAT);

    const first = session.startTurn(CHAT, () => {});
    endTurn(child);

    expect(child.stdin.ended).toBe(true);
    expect(session.idle).toBe(false);
    expect(session.startTurn(CHAT, () => {})).toBeNull();

    child.emit('close', 0, null);
    await first?.done;
  });

  it('falls back to killing the group on cancel, having no session to protect', () => {
    // The in-protocol interrupt exists to spare the MCP servers of a process
    // that will serve more turns. A one-shot turn's process dies with it either
    // way, so the kill is both correct and the more certain stop.
    const { spawn, child } = fakeSpawn();
    const handle = new ClaudeAdapter({ spawn, waitForMcpServers: false }).start(
      CHAT,
      () => {},
    );
    const openingBytes = child.stdin.written.length;

    handle.cancel();

    expect(after(child, openingBytes)).toBe('');
    expect(child.kills).toBe(1);
  });
});

describe('a CLI that cannot host a session', () => {
  it('serves one turn even when the caller asks for a run-scoped one', async () => {
    // A turn with no mode at all — a geniro probe — has no dialogue and is no
    // user's turn, so its stdin is closed after its prompt and there is no
    // channel for a second one. The caller's opt-in cannot override that.
    const { spawn, child } = fakeSpawn();
    const session = new ClaudeAdapter({
      spawn,
      waitForMcpServers: false,
    }).startSession({ prompt: 'p', cwd: '/proj' }, { runScoped: true });

    const first = session.startTurn({ prompt: 'p', cwd: '/proj' }, () => {});
    expect(child.stdin.ended).toBe(true);
    expect(
      session.startTurn({ prompt: 'p', cwd: '/proj' }, () => {}),
    ).toBeNull();

    child.emit('close', 0, null);
    await first?.done;
  });
});

/**
 * A child that answers `mcp_status` the way claude 2.1.232 does — the one
 * behavioural variant this spec needs, kept a subclass here rather than added
 * to the shared double (which must decide nothing).
 *
 * `servers` is what each successive poll is told; the last entry repeats, since
 * the gate keeps asking until two readings agree.
 */
class McpStatusChild extends FakeChild {
  polls = 0;

  constructor(
    private readonly readings: readonly (readonly {
      name: string;
      status: string;
    }[])[],
  ) {
    super();
    const stdin = this.stdin;
    const write = stdin.write.bind(stdin);
    stdin.write = (chunk: string): boolean => {
      const accepted = write(chunk);
      for (const raw of chunk.split('\n')) {
        const line = raw.trim();
        if (!line.includes('"mcp_status"')) {
          continue;
        }
        const { request_id: id } = JSON.parse(line) as { request_id: string };
        const rows = this.readings[this.polls] ?? this.readings.at(-1) ?? [];
        this.polls += 1;
        // On the next tick, like a real reply — a synchronous one would arrive
        // inside the driver's own `write` call.
        setImmediate(() =>
          this.stdout.emitData(
            `${JSON.stringify({
              type: 'control_response',
              response: {
                subtype: 'success',
                request_id: id,
                response: { mcpServers: rows },
              },
            })}\n`,
          ),
        );
      }
      return accepted;
    };
  }
}

describe('what a stopped claude turn is recorded at', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A chat turn whose last poll, seconds before Stop, read $7. */
  async function turnPolledAtSeven() {
    vi.useFakeTimers();
    const child = new McpStatusChild([[{ name: 'a', status: 'connected' }]]);
    const { spawn } = fakeSpawn(child);
    const between: AgentEvent[] = [];
    const session = new ClaudeAdapter({ spawn }).startSession(CHAT, {
      runScoped: true,
      onBetweenTurnEvent: (event) => between.push(event),
    });
    const events: AgentEvent[] = [];
    const handle = session.startTurn(CHAT, (event) => events.push(event));
    await vi.advanceTimersByTimeAsync(2 * CLAUDE_MCP_READY_POLL_MS);
    const say = (line: unknown): void =>
      child.stdout.emitData(`${JSON.stringify(line)}\n`);
    const answerCost = (total: number): void => {
      const ask = child.stdin.written
        .trim()
        .split('\n')
        .map((raw) => JSON.parse(raw) as { request_id?: string })
        .filter((line) => line.request_id?.includes('cost-'))
        .at(-1);
      say({
        type: 'control_response',
        response: {
          subtype: 'success',
          request_id: ask?.request_id,
          response: { session: { total_cost_usd: total } },
        },
      });
    };
    say({ type: 'system', subtype: 'init', session_id: 's1' });
    answerCost(0);
    say({ type: 'assistant', session_id: 's1', message: { content: [] } });
    answerCost(7);
    return { child, session, handle, events, between, say, answerCost };
  }

  const cancelledAt = (events: AgentEvent[]): (number | null | undefined)[] =>
    events.flatMap((event) =>
      event.type === 'turn_cancelled' ? [event.usage?.costUsd] : [],
    );

  it('takes the total of the result line the CLI ends on, then ends the process', async () => {
    const { child, session, handle, events, say } = await turnPolledAtSeven();

    handle?.cancel();
    session.close('user-stop');
    expect(child.kills).toBe(0);
    say({
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      session_id: 's1',
      total_cost_usd: 14,
    });
    await handle?.done;
    await Promise.resolve();

    expect(cancelledAt(events)).toEqual([14]);
    expect(child.kills).toBe(1);
  });

  it('takes a last reading of a stretch stopped between turns, then ends the process', async () => {
    const { child, session, handle, say, answerCost, between } =
      await turnPolledAtSeven();
    say({
      type: 'result',
      is_error: false,
      result: 'ok',
      stop_reason: 'end_turn',
      session_id: 's1',
      total_cost_usd: 8,
    });
    await handle?.done;
    say({ type: 'system', subtype: 'init', session_id: 's1' });
    say({
      type: 'assistant',
      session_id: 's1',
      message: { content: [{ type: 'text', text: 'the report is in' }] },
    });
    answerCost(9);

    session.close('user-stop');
    expect(child.kills).toBe(0);
    say({
      type: 'assistant',
      session_id: 's1',
      message: { content: [{ type: 'text', text: 'finished after Stop' }] },
    });
    answerCost(20);
    expect(child.kills).toBe(1);
    child.emit('close', null, 'SIGTERM');

    // $8 of the $20 was the turn's own.
    expect(
      between.flatMap((event) =>
        event.type === 'turn_complete'
          ? [[event.usage?.costUsd, event.billsStopped, event.insideTurn]]
          : [],
      ),
    ).toEqual([[12, true, true]]);
    expect(
      between.flatMap((event) => (event.type === 'text' ? [event.text] : [])),
    ).toEqual(['the report is in']);
  });

  it('ends the process of a stopped stretch at the grace when the cost is never answered', async () => {
    const { child, session, handle, say } = await turnPolledAtSeven();
    say({
      type: 'result',
      is_error: false,
      result: 'ok',
      stop_reason: 'end_turn',
      session_id: 's1',
      total_cost_usd: 8,
    });
    await handle?.done;
    say({
      type: 'assistant',
      session_id: 's1',
      message: { content: [{ type: 'text', text: 'the report is in' }] },
    });

    session.close('user-stop');
    await vi.advanceTimersByTimeAsync(CLAUDE_STOP_CLOSE_GRACE_MS - 1);
    expect(child.kills).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(child.kills).toBe(1);
  });

  it('ends an idle process at once, with nothing left to bill', async () => {
    const { child, session, handle, say } = await turnPolledAtSeven();
    say({
      type: 'result',
      is_error: false,
      result: 'ok',
      stop_reason: 'end_turn',
      session_id: 's1',
      total_cost_usd: 8,
    });
    await handle?.done;

    session.close('user-stop');

    expect(child.kills).toBe(1);
  });

  it('takes the reading asked for at the Stop when the CLI prints no result, and ends the process at the grace', async () => {
    const { child, session, handle, events, answerCost } =
      await turnPolledAtSeven();

    handle?.cancel();
    session.close('user-stop');
    answerCost(14);
    await vi.advanceTimersByTimeAsync(CLAUDE_STOP_CLOSE_GRACE_MS - 1);
    expect(child.kills).toBe(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(child.kills).toBe(1);
    child.emit('close', null, 'SIGTERM');

    expect(cancelledAt(events)).toEqual([14]);
  });
});

describe('a claude session holds its first prompt for the MCP servers', () => {
  // The gate's poll gaps run on fake timers, so they never race a real deadline.
  afterEach(() => {
    vi.useRealTimers();
  });

  it('sends nothing until the CLI reports every server settled', async () => {
    vi.useFakeTimers();
    // The wiring, pinned end to end: the gate lives on the driver and the hold
    // lives in the transport, but neither does anything unless the session
    // actually hands one to the other. Without that one line the fix is inert
    // and every other spec here still passes.
    const child = new McpStatusChild([
      [{ name: 'playwright', status: 'pending' }],
      [{ name: 'playwright', status: 'connected' }],
      [{ name: 'playwright', status: 'connected' }],
    ]);
    const { spawn } = fakeSpawn(child);
    const session = new ClaudeAdapter({ spawn }).startSession(CHAT, {
      runScoped: true,
    });

    const first = session.startTurn(CHAT, () => {});
    expect(first).not.toBeNull();
    // Polling has begun and the user's message has NOT gone out with it.
    expect(child.stdin.written).not.toContain('first');

    await vi.advanceTimersByTimeAsync(3 * CLAUDE_MCP_READY_POLL_MS);
    expect(child.stdin.written).toContain('first');
    // Three readings: pending, settled, and the repeat that confirms it.
    expect(child.polls).toBe(3);
    endTurn(child);
    await first?.done;
  });

  it('does not hold the SECOND turn — the wait belongs to the process', async () => {
    vi.useFakeTimers();
    // Re-asking would add the poll gap to every message of the chat, and could
    // never find anything: the servers have been up since the first turn.
    const child = new McpStatusChild([[{ name: 'a', status: 'connected' }]]);
    const { spawn } = fakeSpawn(child);
    const session = new ClaudeAdapter({ spawn }).startSession(CHAT, {
      runScoped: true,
    });

    const first = session.startTurn(CHAT, () => {});
    await vi.advanceTimersByTimeAsync(2 * CLAUDE_MCP_READY_POLL_MS);
    expect(child.stdin.written).toContain('first');
    endTurn(child);
    await first?.done;
    const pollsAfterFirst = child.polls;
    const bytes = child.stdin.written.length;

    const second = session.startTurn({ ...CHAT, prompt: 'second' }, () => {});
    expect(second).not.toBeNull();
    // Synchronously on stdin, with no poll in front of it.
    expect(after(child, bytes)).toContain('second');
    expect(child.polls).toBe(pollsAfterFirst);
    endTurn(child);
    await second?.done;
  });

  it('does not hold a turn that loads no servers by construction', async () => {
    // `isolateMcpServers` runs under `--strict-mcp-config` with an empty
    // config, so there is nothing to dial and every poll would return the same
    // empty list until the grace ran out — on a turn geniro cancels after one
    // line anyway.
    const child = new McpStatusChild([[]]);
    const { spawn } = fakeSpawn(child);
    const session = new ClaudeAdapter({ spawn }).startSession(
      { ...CHAT, isolateMcpServers: true },
      { runScoped: true },
    );

    session.startTurn({ ...CHAT, isolateMcpServers: true }, () => {});

    expect(child.stdin.written).toContain('first');
    expect(child.polls).toBe(0);
  });
});

describe("a claude session's scratchpad", () => {
  const TEMP = realpathSync(tmpdir());
  const TEMP_ROOT = join(TEMP, `claude-${process.getuid?.()}`);
  const padOf = (id: string, root = TEMP_ROOT): string =>
    join(root, '-proj', id, 'scratchpad');

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  let current: SpawnFn;
  const newAdapter = (): ClaudeAdapter =>
    new ClaudeAdapter({
      spawn: (command, args, options) => current(command, args, options),
      waitForMcpServers: false,
    });

  /** A process started for a turn, with the id geniro opened its session under. */
  function started(
    input: Partial<AgentTurnInput> = {},
    adapter: ClaudeAdapter = newAdapter(),
  ) {
    vi.stubEnv('CLAUDE_CODE_TMPDIR', TEMP);
    const { spawn, child, captured } = fakeSpawn();
    current = spawn;
    const turn = { ...CHAT, ...input };
    const session = adapter.startSession(turn, { runScoped: true });
    const handle = session.startTurn(turn, () => {});
    const args = captured.args ?? [];
    return {
      child,
      session,
      handle,
      held:
        input.resumeSessionId ?? args[args.indexOf('--session-id') + 1] ?? '',
      init: (id: string, scratchpadPath?: string): void =>
        child.stdout.emitData(
          `${JSON.stringify({ type: 'system', subtype: 'init', session_id: id, scratchpad_path: scratchpadPath })}\n`,
        ),
    };
  }

  it('is the one named for the id geniro opened the session under, on every turn of a kept process', async () => {
    const { session, child, handle, held, init } = started();
    expect(session.scratchpad ?? null).toBeNull();
    init(held, padOf(held));
    expect(session.scratchpad).toBe(padOf(held));
    endTurn(child);
    await handle?.done;

    session.startTurn({ ...CHAT, prompt: 'second' }, () => {});
    init(held, padOf(held));
    expect(session.scratchpad).toBe(padOf(held));
  });

  it('is none once the CLI moved to a session geniro did not open, until a process is started on it', () => {
    const { session, held, init } = started();
    init(held, padOf(held));
    init('moved-on', padOf('moved-on'));
    expect(session.scratchpad ?? null).toBeNull();

    const resumed = started({ resumeSessionId: 'moved-on' });
    resumed.init('moved-on', padOf('moved-on'));
    expect(resumed.session.scratchpad).toBe(padOf('moved-on'));
  });

  it('leaves the plugins its process loaded named when the scratchpad is not taken', () => {
    const { child, session } = started();
    child.stdout.emitData(
      `${JSON.stringify({
        type: 'system',
        subtype: 'init',
        session_id: 'moved-on',
        scratchpad_path: padOf('moved-on'),
        plugins: [{ name: 'guard', source: 'guard@market', path: '/p/guard' }],
      })}\n`,
    );
    expect(session.scratchpad ?? null).toBeNull();
    expect(session.loadedHooks?.plugins).toEqual([
      { key: 'guard@market', installPath: '/p/guard', hooks: null },
    ]);
  });

  it('is none for a fork, which answers under an id of its own', () => {
    const { session, init } = started({ resumeSessionId: 'parent' });
    init('forked', padOf('forked'));
    expect(session.scratchpad ?? null).toBeNull();
  });

  it("is each process's own where one adapter serves two members", () => {
    const adapter = newAdapter();
    const first = started({}, adapter);
    const second = started({}, adapter);
    first.init(first.held, padOf(first.held));
    second.init(first.held, padOf(first.held));

    expect(first.session.scratchpad).toBe(padOf(first.held));
    expect(second.session.scratchpad ?? null).toBeNull();
  });

  it("is none outside the folder Claude Code keeps its user's temporary files in", () => {
    const { session, held, init } = started();
    for (const path of [
      padOf(held, '/Users/someone'),
      padOf(held, join(TEMP, 'claude-0')),
      join(TEMP_ROOT, held, 'scratchpad'),
      join(TEMP_ROOT, 'a', 'b', held, 'scratchpad'),
    ]) {
      init(held, path);
      expect(session.scratchpad ?? null).toBeNull();
    }
  });
});
