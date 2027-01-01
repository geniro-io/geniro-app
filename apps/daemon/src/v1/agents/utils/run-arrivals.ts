import { AsyncLocalStorage } from 'node:async_hooks';

import { yieldToEventLoop } from './event-loop-slices';

/** A message on its way into a run, until it has the turn it goes to. */
interface Arrival {
  readonly runId: string;
  readonly over: Promise<void>;
  open: boolean;
  end(): void;
}

const arrivals = new Map<string, Set<Arrival>>();
const current = new AsyncLocalStorage<Arrival>();

function arrivalOf(runId: string): Arrival | undefined {
  const arrival = current.getStore();
  return arrival?.runId === runId && arrival.open ? arrival : undefined;
}

function opened(runId: string): Arrival {
  const open = arrivals.get(runId) ?? new Set<Arrival>();
  arrivals.set(runId, open);
  let over!: () => void;
  const arrival: Arrival = {
    runId,
    over: new Promise((resolve) => {
      over = resolve;
    }),
    open: true,
    end: () => {
      arrival.open = false;
      open.delete(arrival);
      if (open.size === 0 && arrivals.get(runId) === open) {
        arrivals.delete(runId);
      }
      over();
    },
  };
  open.add(arrival);
  return arrival;
}

/**
 * Runs `send`, which reads the thread before its message reaches the agents.
 * Those reads give the event loop turns, and what ends the run's work is asked
 * for in them: {@link messagesArrived} makes it wait for the message instead of
 * finding nothing to end. A send made inside another is the same message.
 */
export async function arriving<T>(
  runId: string,
  send: () => Promise<T>,
): Promise<T> {
  if (arrivalOf(runId) !== undefined) {
    return send();
  }
  const arrival = opened(runId);
  try {
    return await current.run(arrival, send);
  } finally {
    arrival.end();
  }
}

/**
 * Hands the message over once nothing is left to read: `deliver` claims the
 * turn before the event loop turns, and from then on a Stop reaches the turn
 * itself. A `deliver` refused at once leaves the message on its way, for a
 * caller that then sends it elsewhere.
 */
export function handOver<T>(
  runId: string,
  deliver: () => Promise<T>,
): Promise<T> {
  const arrival = arrivalOf(runId);
  const delivery = deliver();
  let refused = false;
  delivery.catch(() => {
    refused = true;
  });
  void yieldToEventLoop().then(() => {
    if (!refused) {
      arrival?.end();
    }
  });
  return delivery;
}

/** Lets a Stop through to the message this one is queued behind. */
export function waitingItsTurn(runId: string): void {
  arrivalOf(runId)?.end();
}

/** Resolves once the messages already on their way into the run have reached it. */
export function messagesArrived(runId: string): Promise<unknown> | undefined {
  const open = arrivals.get(runId);
  return open && Promise.all([...open].map(({ over }) => over));
}
