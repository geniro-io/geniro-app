import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeChild } from '../__tests__/fake-child';
import { tempDir } from '../__tests__/temp-dir';
import type { AgentEvent, AgentSession } from '../adapters/adapter.types';
import { ClaudeAdapter } from '../adapters/claude/claude.adapter';
import { CLAUDE_MCP_READY_SILENCE_MS } from '../adapters/claude/claude.const';
import type { SpawnedProcess } from '../utils/spawn-cli';
import { AgentSessionRegistry } from './agent-session.registry';

const SESSION = '73332786-7f62-4c28-9b3b-2bdcd57c992f';

const CODE_MODE_NOTICE =
  "Code Mode (experimental) isn't available: Claude Code couldn't read your organization's settings or policy (starting Claude Code again may help). Starting with the ordinary tools.";

const CLI_SENTENCE =
  "Failed to resume session: This session is in Code Mode (experimental), which isn't available right now: Claude Code couldn't read your organization's settings or policy (starting Claude Code again may help).";

function refusalLines(code: string, sentence: string): unknown[] {
  return [
    {
      type: 'system',
      subtype: 'notification',
      key: 'code-mode-opt-in',
      text: CODE_MODE_NOTICE,
      code_mode_refusal: code,
      session_id: SESSION,
    },
    {
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      num_turns: 0,
      duration_ms: 0,
      total_cost_usd: 0,
      session_id: SESSION,
      errors: [sentence],
      code_mode_refusal: `opt_in_refused_${code}`,
      resume_failed: true,
    },
  ];
}

describe('AgentSessionRegistry — a Claude session refused for now', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function startResumedTurn(
    options: { waitForMcpServers: boolean } = { waitForMcpServers: false },
  ) {
    const children: FakeChild[] = [];
    const argv: string[][] = [];
    const adapter = new ClaudeAdapter({
      ...options,
      homeDir: tempDir('claude-refused-start-'),
      spawn: (_command, args) => {
        const child = new FakeChild();
        children.push(child);
        argv.push(args);
        return child as unknown as SpawnedProcess;
      },
    });
    const registry = new AgentSessionRegistry(3);
    const events: AgentEvent[] = [];
    const restarted: AgentSession[] = [];
    const handle = registry.startTurn(
      'run-1',
      adapter,
      {
        prompt: 'carry on',
        cwd: '/proj',
        resumeSessionId: SESSION,
        approvalMode: 'ask',
      },
      (event) => events.push(event),
      undefined,
      undefined,
      undefined,
      (session) => restarted.push(session),
    );
    let settled = false;
    void handle.done.then(() => {
      settled = true;
    });
    const say = (index: number, lines: unknown[]): void => {
      for (const line of lines) {
        children[index]!.stdout.emitData(`${JSON.stringify(line)}\n`);
      }
    };
    const refuse = async (
      index: number,
      code = 'admin_unread',
      sentence = CLI_SENTENCE,
    ): Promise<void> => {
      say(index, refusalLines(code, sentence));
      children[index]!.emit('close', 1, null);
      await vi.advanceTimersByTimeAsync(0);
    };
    return {
      registry,
      children,
      argv,
      events,
      restarted,
      handle,
      say,
      refuse,
      isSettled: () => settled,
    };
  }

  it('starts the same turn again after a pause and reports only its answer', async () => {
    const turn = startResumedTurn();
    await turn.refuse(0);

    expect(turn.children).toHaveLength(1);
    expect(turn.isSettled()).toBe(false);
    expect(turn.events).toEqual([
      {
        type: 'notice',
        severity: 'info',
        message:
          "Claude could not read your organization's policy, which Code mode needs. Trying again in 5s (attempt 1 of 2).",
      },
    ]);

    await vi.advanceTimersByTimeAsync(5_000);
    expect(turn.children).toHaveLength(2);
    expect(turn.argv[1]).toEqual(turn.argv[0]);
    expect(turn.argv[1]).toContain(SESSION);
    expect(turn.children[1]!.stdin.written).toBe(
      turn.children[0]!.stdin.written,
    );
    expect(turn.restarted).toEqual([turn.registry.peek('run-1')]);

    turn.say(1, [
      { type: 'system', subtype: 'init', session_id: SESSION },
      {
        type: 'result',
        is_error: false,
        result: 'done',
        stop_reason: 'end_turn',
        session_id: SESSION,
      },
    ]);
    turn.children[1]!.emit('close', 0, null);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(turn.isSettled()).toBe(true);
    expect(turn.children).toHaveLength(2);
    expect(turn.events.map((event) => event.type)).toEqual([
      'notice',
      'session',
      'turn_complete',
    ]);
  });

  it('ends in one plain error after two more refusals', async () => {
    const turn = startResumedTurn();
    await turn.refuse(0);
    await vi.advanceTimersByTimeAsync(5_000);
    await turn.refuse(1);
    await vi.advanceTimersByTimeAsync(15_000);
    await turn.refuse(2);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(turn.isSettled()).toBe(true);
    expect(turn.children).toHaveLength(3);
    expect(turn.events.map((event) => event.type)).toEqual([
      'notice',
      'notice',
      'error',
    ]);
    expect(turn.events.at(-1)).toMatchObject({
      message:
        "Claude could not read your organization's policy, so it did not continue this conversation in Code mode. Nothing was sent to it. Check the network or VPN, then try again.",
      detail: {
        code: 'opt_in_refused_admin_unread',
        cliMessage: CLI_SENTENCE,
      },
    });
  });

  it('gives a notice of the refused start only once', async () => {
    const turn = startResumedTurn({ waitForMcpServers: true });
    for (const [index, pause] of [
      [0, 5_000],
      [1, 15_000],
      [2, 0],
    ] as const) {
      await vi.advanceTimersByTimeAsync(CLAUDE_MCP_READY_SILENCE_MS + 2_000);
      await turn.refuse(index);
      await vi.advanceTimersByTimeAsync(pause);
    }

    const notices = turn.events.flatMap((event) =>
      event.type === 'notice' ? [event.message] : [],
    );
    expect(turn.events.at(-1)?.type).toBe('error');
    expect(notices).toHaveLength(3);
    expect(new Set(notices).size).toBe(3);
  });

  it('a Stop during the pause ends the turn and starts nothing', async () => {
    const turn = startResumedTurn();
    await turn.refuse(0);
    turn.handle.cancel();
    await vi.advanceTimersByTimeAsync(60_000);

    expect(turn.isSettled()).toBe(true);
    expect(turn.children).toHaveLength(1);
    expect(turn.events.at(-1)).toEqual({ type: 'turn_cancelled' });
  });

  it("does not try again on a refusal that will not pass, and says the CLI's own reason", async () => {
    const turn = startResumedTurn();
    const sentence =
      'Failed to resume session: Anthropic has turned it off for now.';
    await turn.refuse(0, 'turned_off', sentence);
    await vi.advanceTimersByTimeAsync(60_000);

    expect(turn.children).toHaveLength(1);
    expect(turn.events).toEqual([
      expect.objectContaining({ type: 'error', message: sentence }),
    ]);
  });

  it('still tells a session that opens without Code Mode why', async () => {
    const turn = startResumedTurn();
    turn.say(0, [
      refusalLines('admin_unread', CLI_SENTENCE)[0],
      { type: 'system', subtype: 'init', session_id: SESSION },
    ]);

    expect(turn.events).toContainEqual({
      type: 'notice',
      message: CODE_MODE_NOTICE,
      severity: 'warning',
    });
  });
});
