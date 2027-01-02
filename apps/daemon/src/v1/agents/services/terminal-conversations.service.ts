import { EntityManager } from '@mikro-orm/sqlite';
import {
  type BeforeApplicationShutdown,
  Injectable,
  Logger,
  Optional,
} from '@nestjs/common';

import type { ConversationPlace } from '../adapters/adapter.types';
import type { AgentAdapter } from '../adapters/agent-adapter';
import type { TerminalWait } from '../chat.types';
import { RunDao } from '../dao/run.dao';
import { terminalStoppedNote } from '../utils/session-replacement-notes';
import {
  readTerminalWaits,
  terminalWaitsColumn,
} from '../utils/terminal-waits';
import { AgentSessionRegistry } from './agent-session.registry';
import { ApprovalRegistry } from './approval-registry';
import { RunNoticeWriter } from './run-notice.writer';

/** How often a conversation something waits for is looked at again. */
export const TERMINAL_LOOK_MS = 1_500;

/** The transcript row of a turn that waits. */
export const WAITS_FOR_TERMINAL =
  'Held while this conversation is open in a terminal on your Mac. Close it there to go on.';

/** Why a kept process is replaced, as the agent reads it when that stops its commands. */
const WENT_ON_IN_TERMINAL =
  'the user went on with this conversation in a terminal';

/** A conversation whose process Geniro keeps between turns. */
interface KeptConversation {
  runId: string;
  adapter: AgentAdapter;
  place: ConversationPlace;
  /** Whose it is, in a team. */
  agent: string | null;
}

/**
 * Keeps one conversation in one place at a time, for a CLI that would let the
 * user's terminal and Geniro's process go on in it side by side, each without
 * the other's words (`AgentAdapter.isOpenInTerminal`). Geniro never ends the
 * terminal: it starts no turn until the user has closed it, then starts one
 * that knows what was said there, and closes its own process, which background
 * work would wake into a turn of its own. What a waiting turn has to give is kept on the
 * run until its agent took it, so a daemon stopped meanwhile gives it after the
 * restart.
 */
@Injectable()
export class TerminalConversations implements BeforeApplicationShutdown {
  private readonly logger = new Logger(TerminalConversations.name);
  /** What the store held as each conversation's last turn began, by session key. */
  private readonly sizes = new Map<string, number>();
  /** The conversations a turn waits for now. */
  private readonly waiting = new Set<string>();
  /** The conversations whose kept turn no agent has taken yet. */
  private readonly owed = new Set<string>();
  /** The writes of `Run.terminalWaits`, one after another: each replaces the whole column. */
  private writes: Promise<void> = Promise.resolve();
  /** By session key; looked at every {@link lookMs} while there is any. */
  private readonly kept = new Map<string, KeptConversation>();
  private looking = false;
  /** Aborted as the daemon stops: from then on a turn that ends was cut off, so what it had to give is kept. */
  private readonly shutdown = new AbortController();
  /** A test seam over {@link TERMINAL_LOOK_MS}. */
  lookMs = TERMINAL_LOOK_MS;

  constructor(
    private readonly sessions: AgentSessionRegistry,
    private readonly approvals: ApprovalRegistry,
    /** Absent (the positional specs): a waiting turn lives in memory only. */
    @Optional() private readonly runs?: RunDao,
    @Optional() private readonly em?: EntityManager,
    @Optional() private readonly notices?: RunNoticeWriter,
  ) {}

  beforeApplicationShutdown(): void {
    this.shutdown.abort();
  }

  /**
   * The process under `key` is in this conversation from now on: once the user
   * opens that in a terminal, it is closed as soon as it answers no turn.
   */
  opened(key: string, conversation: KeptConversation): void {
    if (!conversation.adapter.handsOverOnlyAtRest()) {
      return;
    }
    this.kept.set(key, conversation);
    void this.lookAfterKept();
  }

  private async lookAfterKept(): Promise<void> {
    if (this.looking) {
      return;
    }
    this.looking = true;
    while (this.kept.size > 0) {
      await pause(this.lookMs, this.shutdown.signal);
      if (this.shutdown.signal.aborted) {
        break;
      }
      for (const [key, conversation] of [...this.kept]) {
        await this.leaveToTerminal(key, conversation);
      }
    }
    this.looking = false;
  }

  private async leaveToTerminal(
    key: string,
    { runId, adapter, place, agent }: KeptConversation,
  ): Promise<void> {
    if (this.sessions.peek(key) === null) {
      this.kept.delete(key);
      return;
    }
    if (
      !this.sessions.restsUnder(key) ||
      !(await adapter.isOpenInTerminal(place))
    ) {
      return;
    }
    const stopped = this.sessions.closeForTerminal(key);
    if (stopped === null) {
      return;
    }
    this.kept.delete(key);
    const note = terminalStoppedNote(stopped, agent);
    if (note !== null) {
      this.sessions.oweKeyNote(key, note.prompt);
      await this.notices?.warn(runId, note.transcript, note.caption);
    }
  }

  /** Whether the turn of `key` waits for a terminal to be closed. */
  waits(key: string): boolean {
    return this.waiting.has(key);
  }

  /**
   * Hold a turn about to start until no terminal has its conversation, then
   * have a kept process that missed what was said there replaced. Resolves at
   * once when `signal` fires: the caller gives the turn up itself.
   */
  async beforeTurn({
    runId,
    key,
    adapter,
    place,
    turn,
    again = false,
    signal,
    onWait,
  }: {
    runId: string;
    /** The conversation's key in `AgentSessionRegistry`. */
    key: string;
    adapter: AgentAdapter;
    /** Null for a conversation that has not started. */
    place: ConversationPlace | null;
    /** What the turn has to give, or null when nothing of it can be given later. */
    turn: TerminalWait | null;
    /** `turn` is what an earlier launch kept, given now. */
    again?: boolean;
    signal: AbortSignal;
    /** Called as the wait begins and as it ends, with `awaiting` already right. */
    onWait: (waiting: boolean) => void;
  }): Promise<void> {
    if (again) {
      this.owed.add(key);
    }
    if (place === null) {
      this.sizes.set(key, 0);
      return;
    }
    if (await adapter.isOpenInTerminal(place)) {
      const release = this.approvals.waitOnTerminal(runId);
      try {
        if (turn !== null) {
          this.owed.add(key);
          await this.rewrite(runId, (waits) => waits.set(key, turn));
        }
        this.waiting.add(key);
        onWait(true);
        await this.untilClosed(adapter, place, signal);
      } finally {
        this.waiting.delete(key);
        release();
        onWait(false);
      }
      if (signal.aborted) {
        this.ended(runId, key);
        return;
      }
    }
    const size = await adapter.conversationSize(place);
    if (
      this.sessions.peek(key) !== null &&
      (await adapter.grewElsewhere(place, this.sizes.get(key) ?? 0))
    ) {
      this.sessions.retire(key, WENT_ON_IN_TERMINAL);
    }
    this.sizes.set(key, size);
  }

  /** The turn of `key` starts again after a restart: what the run keeps for it stays until its agent took it. */
  givesAgain(key: string): void {
    this.owed.add(key);
  }

  /** Whether the run still keeps what the turn of `key` has to give. */
  owes(key: string): boolean {
    return this.owed.has(key);
  }

  /** A message the user sent to the waiting turn of `key`, which gives it too. */
  async alsoGives(runId: string, key: string, seq: number): Promise<void> {
    await this.rewrite(runId, (waits) => {
      const turn = waits.get(key);
      if (turn !== undefined && !turn.messageSeqs.includes(seq)) {
        waits.set(key, { ...turn, messageSeqs: [...turn.messageSeqs, seq] });
      }
    });
  }

  /** The agent of `key` read its prompt: nothing of that turn is given again. */
  taken(runId: string, key: string): void {
    if (this.owed.delete(key)) {
      void this.rewrite(runId, (waits) => waits.delete(key));
    }
  }

  /** The turn of `key` is over, or never started: {@link taken}, unless the daemon is what ends it. */
  ended(runId: string, key: string): void {
    if (!this.shutdown.signal.aborted) {
      this.taken(runId, key);
    }
  }

  private rewrite(
    runId: string,
    change: (waits: Map<string, TerminalWait>) => void,
  ): Promise<void> {
    const { runs, em } = this;
    if (runs === undefined || em === undefined) {
      return Promise.resolve();
    }
    this.writes = this.writes.then(async () => {
      try {
        const fork = em.fork();
        const waits = readTerminalWaits(
          await runs.terminalWaitsOf(runId, fork),
        );
        change(waits);
        await runs.setTerminalWaits(runId, terminalWaitsColumn(waits), fork);
      } catch (err) {
        this.logger.error(
          `run ${runId}: could not record the turn that waits for a terminal: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    });
    return this.writes;
  }

  private async untilClosed(
    adapter: AgentAdapter,
    place: ConversationPlace,
    signal: AbortSignal,
  ): Promise<void> {
    do {
      await pause(this.lookMs, signal);
    } while (!signal.aborted && (await adapter.isOpenInTerminal(place)));
  }
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    timer.unref();
    signal.addEventListener('abort', done, { once: true });
    if (signal.aborted) {
      done();
    }
  });
}
