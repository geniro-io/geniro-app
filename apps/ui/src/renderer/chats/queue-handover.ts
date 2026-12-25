import type { DaemonClient } from '../daemon-client';
import {
  type QueuedMessage,
  readStoredQueueState,
  storedQueueScopes,
  writeStoredQueueState,
} from './queued-message-store';

const THREAD_CARD_SCOPE = 'command-center-thread:';

/** The queue scope of a command center card's chat. */
export function threadCardQueueScope(runId: string): string {
  return `${THREAD_CARD_SCOPE}${runId}`;
}

/** One run's queued messages as they change hands, with what holds them. */
export interface HandedQueue {
  messages: QueuedMessage[];
  paused: boolean;
  stopping: boolean;
  owedAfterStop: boolean;
  /** The messages whose Send now the running turn refused as busy: a Stop lets the first of them out. */
  refusedSends: string[];
}

/** The always-mounted chat screen, which sends what a closed surface left queued. */
export interface QueueKeeper {
  /** With `send`, the head goes out now if the thread is free to take it. */
  adopt: (runId: string, handed: HandedQueue, send: boolean) => void;
  /** Gives back what `origin` queued and is not on its way. */
  release: (runId: string, origin: string) => HandedQueue | null;
}

/** A surface on screen that takes its own queued messages back. */
export interface QueueBorrower {
  runId: string;
  origin: string;
  /** `late`: they arrived after the surface had already opened. */
  take: (handed: HandedQueue, late: boolean) => void;
}

interface Exchange {
  keeper: QueueKeeper | null;
  borrowers: Set<QueueBorrower>;
}

const exchanges = new WeakMap<DaemonClient, Exchange>();

function exchangeOf(client: DaemonClient): Exchange {
  const exchange = exchanges.get(client) ?? {
    keeper: null,
    borrowers: new Set<QueueBorrower>(),
  };
  exchanges.set(client, exchange);
  return exchange;
}

function storedMessages(
  scope: string,
): { runId: string; handed: HandedQueue }[] {
  const { queues, paused } = readStoredQueueState(scope);
  return Object.entries(queues).map(([runId, messages]) => ({
    runId,
    handed: {
      messages: messages.map((message) => ({ ...message, origin: scope })),
      paused: paused.has(runId),
      stopping: false,
      owedAfterStop: false,
      refusedSends: [],
    },
  }));
}

/**
 * Register the keeper. It also takes what cards left in storage, without
 * sending: a turn must not start in a thread only because the app did.
 */
export function keepQueues(
  client: DaemonClient,
  keeper: QueueKeeper,
): () => void {
  const exchange = exchangeOf(client);
  exchange.keeper = keeper;
  for (const scope of storedQueueScopes(THREAD_CARD_SCOPE)) {
    if ([...exchange.borrowers].some((borrower) => borrower.origin === scope)) {
      continue;
    }
    for (const { runId, handed } of storedMessages(scope)) {
      keeper.adopt(runId, handed, false);
    }
    writeStoredQueueState(
      { queues: {}, paused: new Set(), sending: {} },
      scope,
    );
  }
  return () => {
    if (exchange.keeper === keeper) {
      exchange.keeper = null;
    }
  };
}

export function borrowQueue(
  client: DaemonClient,
  borrower: QueueBorrower,
): () => void {
  const exchange = exchangeOf(client);
  exchange.borrowers.add(borrower);
  if (exchange.keeper === null) {
    for (const { runId, handed } of storedMessages(borrower.origin)) {
      if (runId === borrower.runId) {
        borrower.take(handed, false);
      }
    }
  } else {
    const handed = exchange.keeper.release(borrower.runId, borrower.origin);
    if (handed !== null) {
      borrower.take(handed, false);
    }
  }
  return () => {
    exchange.borrowers.delete(borrower);
  };
}

/** False when nobody can take them, so they stay with the caller. */
export function handQueueOver(
  client: DaemonClient,
  runId: string,
  origin: string,
  handed: HandedQueue,
): boolean {
  const exchange = exchangeOf(client);
  const borrower = [...exchange.borrowers].find(
    (entry) => entry.runId === runId && entry.origin === origin,
  );
  if (borrower !== undefined) {
    borrower.take(handed, true);
    return true;
  }
  if (exchange.keeper === null) {
    return false;
  }
  exchange.keeper.adopt(runId, handed, true);
  return true;
}
