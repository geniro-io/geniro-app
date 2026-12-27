import { isClosedStatus } from '../tasks.types';
import { parseLabels } from './task-labels';

/**
 * The ids of the cards a card waits on, tolerating a corrupt column the way
 * `parseLabels` does: a bad row reads as blocked by nothing, never as a board
 * that fails to load.
 */
export function parseBlockedBy(raw: string): string[] {
  return [...new Set(parseLabels(raw))];
}

/** What the checks need to know of one card of the project. */
export interface BlockerCard {
  id: string;
  title: string;
  status: string;
  blockedBy: readonly string[];
}

/**
 * Why a card may not wait on `blockerIds`, or null when it may. `taskId` is
 * null for a card not created yet, which nothing can wait on, so it can close
 * no loop. `cards` holds the project's live cards; `elsewhere` the ids among
 * `blockerIds` that name a live card of ANOTHER project, each worded for the
 * reader. `name` words a card
 * for the reader (its key, else its title).
 */
export function blockersRefusal(input: {
  taskId: string | null;
  blockerIds: readonly string[];
  cards: ReadonlyMap<string, BlockerCard>;
  elsewhere: ReadonlyMap<string, string>;
  name: (card: BlockerCard) => string;
}): string | null {
  const { taskId, blockerIds, cards, elsewhere, name } = input;
  for (const id of blockerIds) {
    if (id === taskId) {
      return 'a card cannot be blocked by itself';
    }
    const other = elsewhere.get(id);
    if (other !== undefined) {
      return `${other} is on another project's board — only cards of the same project can block each other`;
    }
    if (!cards.has(id)) {
      return `there is no card ${id} on this project's board`;
    }
  }
  if (taskId === null) {
    return null;
  }
  for (const id of blockerIds) {
    const loop = pathTo(id, taskId, cards);
    if (loop !== null) {
      const blocker = cards.get(id)!;
      const chain = loop.map((step) => {
        const card = cards.get(step);
        return card === undefined ? step : name(card);
      });
      return (
        `${name(blocker)} already waits on this card (${chain.join(' → ')}), so blocking this card by it ` +
        'would make a loop in which neither could ever start'
      );
    }
  }
  return null;
}

/**
 * The chain of waits from `from` to `to`, both included, or null when
 * `from` does not (transitively) wait on `to`.
 */
function pathTo(
  from: string,
  to: string,
  cards: ReadonlyMap<string, BlockerCard>,
): string[] | null {
  const cameFrom = new Map<string, string | null>([[from, null]]);
  const queue = [from];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const next of cards.get(current)?.blockedBy ?? []) {
      if (cameFrom.has(next) || !cards.has(next)) {
        continue;
      }
      cameFrom.set(next, current);
      if (next === to) {
        const path = [next];
        let step: string | null = current;
        while (step !== null) {
          path.unshift(step);
          step = cameFrom.get(step) ?? null;
        }
        return path;
      }
      queue.push(next);
    }
  }
  return null;
}

/** Of a card's blockers, the live ones not yet `done` — what the autopilot waits on. */
export function unfinishedBlockers<T extends { status: string }>(
  blockerIds: readonly string[],
  cards: ReadonlyMap<string, T>,
): T[] {
  return blockerIds.flatMap((id) => {
    const card = cards.get(id);
    return card === undefined || isClosedStatus(card.status) ? [] : [card];
  });
}

/** Why the armed autopilot holds a card whose blockers are not all done. */
export function waitingOnBlockersReason(
  blockers: readonly { key: string | null; title: string; status: string }[],
  step: string,
): string {
  const named = blockers
    .map(
      (card) =>
        `${card.key === null ? '' : `${card.key} `}"${card.title}" (${card.status})`,
    )
    .join(', ');
  return `it is blocked by ${named} — the autopilot starts it once every card it is blocked by is done; to start it now, ${step}`;
}
