import type { EntityManager } from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { keptSessionAdapter } from '../__tests__/kept-session';
import type { AgentAdapter } from '../adapters/agent-adapter';
import type { RunDao } from '../dao/run.dao';
import { AgentSessionRegistry } from './agent-session.registry';
import { ApprovalRegistry } from './approval-registry';
import type { RunNoticeWriter } from './run-notice.writer';
import {
  TERMINAL_LOOK_MS,
  TerminalConversations,
} from './terminal-conversations.service';

const INPUT = { prompt: 'p', cwd: '/work' };
const PLACE = { sessionId: 's1', configDir: null, cwd: '/work' };

function world({ kept = true } = {}) {
  const store = { open: false, size: 10, grew: false };
  const adapter = {
    isOpenInTerminal: async () => store.open,
    conversationSize: async () => store.size,
    grewElsewhere: async () => store.grew,
  } as unknown as AgentAdapter;
  const retire = vi.fn();
  const approvals = new ApprovalRegistry();
  const abort = new AbortController();
  const row = { waits: null as string | null };
  const runs = {
    terminalWaitsOf: async () => row.waits,
    setTerminalWaits: async (_runId: string, value: string | null) => {
      row.waits = value;
    },
  } as unknown as RunDao;
  const terminals = new TerminalConversations(
    {
      peek: () => (kept ? {} : null),
      retire,
    } as unknown as AgentSessionRegistry,
    approvals,
    runs,
    { fork: () => ({}) } as unknown as EntityManager,
  );
  const waits: [boolean, string | null][] = [];
  const beforeTurn = () =>
    terminals.beforeTurn({
      runId: 'r1',
      key: 'r1',
      adapter,
      place: PLACE,
      turn: { openerSeq: 1, prompt: 'CI is green', messageSeq: null },
      signal: abort.signal,
      onWait: (waiting) => waits.push([waiting, approvals.awaitingFor('r1')]),
    });
  return {
    store,
    adapter,
    retire,
    approvals,
    terminals,
    abort,
    waits,
    row,
    beforeTurn,
  };
}

describe('TerminalConversations', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts a turn at once and keeps the process when nothing went on in a terminal', async () => {
    const { beforeTurn, retire, waits } = world();
    await beforeTurn();
    expect(waits).toEqual([]);
    expect(retire).not.toHaveBeenCalled();
  });

  it('replaces the kept process that missed what was said in a terminal', async () => {
    const { beforeTurn, retire, store } = world();
    store.grew = true;
    await beforeTurn();
    expect(retire).toHaveBeenCalledWith('r1', expect.any(String));
  });

  it('holds the turn while the terminal is open, says so, and goes on once it is closed', async () => {
    const { beforeTurn, store, waits } = world();
    store.open = true;
    let started = false;
    const turn = beforeTurn().then(() => {
      started = true;
    });
    await vi.advanceTimersByTimeAsync(TERMINAL_LOOK_MS * 3);
    expect(started).toBe(false);
    expect(waits).toEqual([[true, 'terminal']]);

    store.open = false;
    await vi.advanceTimersByTimeAsync(TERMINAL_LOOK_MS);
    await turn;
    expect(waits).toEqual([
      [true, 'terminal'],
      [false, null],
    ]);
  });

  it('ends the wait on a Stop with the terminal still open', async () => {
    const { beforeTurn, store, abort, approvals } = world();
    store.open = true;
    const turn = beforeTurn();
    await vi.advanceTimersByTimeAsync(TERMINAL_LOOK_MS);
    abort.abort();
    await turn;
    expect(approvals.awaitingFor('r1')).toBeNull();
  });

  it('keeps what a waiting turn has to give until its agent took it, and when the daemon is what ends it', async () => {
    const { beforeTurn, store, row, terminals } = world();
    store.open = true;
    const turn = beforeTurn();
    await vi.advanceTimersByTimeAsync(TERMINAL_LOOK_MS);
    expect(row.waits).toContain('CI is green');
    store.open = false;
    await vi.advanceTimersByTimeAsync(TERMINAL_LOOK_MS);
    await turn;
    expect(row.waits).toContain('CI is green');

    terminals.beforeApplicationShutdown();
    terminals.ended('r1', 'r1');
    await vi.advanceTimersByTimeAsync(1);
    expect(row.waits).toContain('CI is green');

    terminals.taken('r1', 'r1');
    await vi.advanceTimersByTimeAsync(1);
    expect(row.waits).toBeNull();
  });

  it('forgets a waiting turn the user stopped', async () => {
    const { beforeTurn, store, abort, row } = world();
    store.open = true;
    const turn = beforeTurn();
    await vi.advanceTimersByTimeAsync(TERMINAL_LOOK_MS);
    abort.abort();
    await turn;
    await vi.advanceTimersByTimeAsync(1);
    expect(row.waits).toBeNull();
  });

  describe('with a process kept in the conversation', () => {
    const kept = () => {
      const store = { open: false };
      const { adapter, kept: processes } = keptSessionAdapter();
      Object.assign(adapter, {
        handsOverOnlyAtRest: () => true,
        isOpenInTerminal: async () => store.open,
      });
      const sessions = new AgentSessionRegistry(4);
      const rows: string[] = [];
      const terminals = new TerminalConversations(
        sessions,
        new ApprovalRegistry(),
        undefined,
        undefined,
        {
          warn: async (_runId: string, message: string) => {
            rows.push(message);
          },
        } as unknown as RunNoticeWriter,
      );
      const start = () => {
        sessions.startTurn('r1', adapter, INPUT, () => {});
        terminals.opened('r1', {
          runId: 'r1',
          adapter,
          place: PLACE,
          agent: null,
        });
      };
      start();
      const look = () => vi.advanceTimersByTimeAsync(TERMINAL_LOOK_MS);
      return {
        store,
        sessions,
        process: processes[0]!,
        processes,
        rows,
        start,
        look,
      };
    };

    it('stops its background command as the terminal opens, says so once, and tells the agent next time', async () => {
      const { store, process, processes, rows, start, look } = kept();
      process.detachedRunning = 1;
      process.runningCommands = ['sleep 75'];
      process.endTurn();
      await look();
      expect(process.alive).toBe(true);

      store.open = true;
      await look();
      expect(process.alive).toBe(false);
      await look();
      expect(rows).toEqual([
        'This conversation was opened in a terminal, so Geniro stopped 1 background command:\n- sleep 75',
      ]);

      start();
      expect(processes[1]!.inputs[0]!.prompt).toContain('- sleep 75');
    });

    it('lets a turn it is answering finish first', async () => {
      const { store, process, look } = kept();
      process.detachedRunning = 1;
      store.open = true;
      await look();
      expect(process.alive).toBe(true);
      process.endTurn();
      await look();
      expect(process.alive).toBe(false);
    });

    it('does not wait for a turn that is held for its sub-agents', async () => {
      const { store, process, rows, look } = kept();
      process.turnHeld = true;
      process.delegatesRunning = 2;
      store.open = true;
      await look();
      expect(process.alive).toBe(false);
      expect(rows).toEqual([
        'This conversation was opened in a terminal, so Geniro stopped 2 sub-agents.',
      ]);
    });

    it('says nothing where nothing was at work', async () => {
      const { store, process, rows, look } = kept();
      process.endTurn();
      store.open = true;
      await look();
      expect(process.alive).toBe(false);
      expect(rows).toEqual([]);
    });
  });
});
