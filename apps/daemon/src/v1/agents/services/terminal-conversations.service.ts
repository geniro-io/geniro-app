import { Injectable } from '@nestjs/common';

import type { ConversationPlace } from '../adapters/adapter.types';
import type { AgentAdapter } from '../adapters/agent-adapter';
import { openInTerminal } from '../utils/run-busy';
import { AgentSessionRegistry } from './agent-session.registry';
import { ApprovalRegistry } from './approval-registry';

/** How often a conversation something waits for is looked at again. */
export const TERMINAL_LOOK_MS = 1_500;

/** The transcript row of a turn that waits. */
export const WAITS_FOR_TERMINAL =
  'Held while this conversation is open in a terminal on your Mac. Close it there to go on.';

/** Why a kept process is replaced, as the agent reads it when that stops its commands. */
const WENT_ON_IN_TERMINAL =
  'the user went on with this conversation in a terminal';

/**
 * Keeps one conversation in one place at a time, for a CLI that would let the
 * user's terminal and Geniro's process go on in it side by side, each without
 * the other's words (`AgentAdapter.isOpenInTerminal`). Geniro never ends the
 * terminal: it starts no turn until the user has closed it, then starts one
 * that knows what was said there.
 */
@Injectable()
export class TerminalConversations {
  /** What the store held as each conversation's last turn began, by session key. */
  private readonly sizes = new Map<string, number>();
  /** The conversations a refused message waits for. */
  private readonly watched = new Set<string>();
  private readonly closedListeners = new Set<() => void>();
  /** A test seam over {@link TERMINAL_LOOK_MS}. */
  lookMs = TERMINAL_LOOK_MS;

  constructor(
    private readonly sessions: AgentSessionRegistry,
    private readonly approvals: ApprovalRegistry,
  ) {}

  /** Told each time a terminal a refused message waited for is closed. */
  onClosed(listener: () => void): () => void {
    this.closedListeners.add(listener);
    return () => this.closedListeners.delete(listener);
  }

  /** Refuse a message its sender keeps and sends again ({@link onClosed}). */
  async refuseWhileOpen(
    adapter: AgentAdapter,
    place: ConversationPlace,
  ): Promise<void> {
    if (!(await adapter.isOpenInTerminal(place))) {
      return;
    }
    void this.watch(adapter, place);
    throw openInTerminal();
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
    signal,
    onWait,
  }: {
    runId: string;
    /** The conversation's key in `AgentSessionRegistry`. */
    key: string;
    adapter: AgentAdapter;
    /** Null for a conversation that has not started. */
    place: ConversationPlace | null;
    signal: AbortSignal;
    /** Called as the wait begins and as it ends, with `awaiting` already right. */
    onWait: (waiting: boolean) => void;
  }): Promise<void> {
    if (place === null) {
      this.sizes.set(key, 0);
      return;
    }
    if (await adapter.isOpenInTerminal(place)) {
      const release = this.approvals.waitOnTerminal(runId);
      onWait(true);
      try {
        await this.untilClosed(adapter, place, signal);
      } finally {
        release();
        onWait(false);
      }
      if (signal.aborted) {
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

  private async watch(
    adapter: AgentAdapter,
    place: ConversationPlace,
  ): Promise<void> {
    const conversation = JSON.stringify([place.configDir, place.sessionId]);
    if (this.watched.has(conversation)) {
      return;
    }
    this.watched.add(conversation);
    await this.untilClosed(adapter, place);
    this.watched.delete(conversation);
    for (const listener of this.closedListeners) {
      listener();
    }
  }

  private async untilClosed(
    adapter: AgentAdapter,
    place: ConversationPlace,
    signal?: AbortSignal,
  ): Promise<void> {
    do {
      await pause(this.lookMs, signal);
    } while (
      signal?.aborted !== true &&
      (await adapter.isOpenInTerminal(place))
    );
  }
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    timer.unref();
    signal?.addEventListener('abort', done, { once: true });
    if (signal?.aborted === true) {
      done();
    }
  });
}
