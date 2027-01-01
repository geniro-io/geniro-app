import { createContext } from 'react';

import type { DockCard } from './pinned-requests';

/** Where the open cards of the started chats stand: in the chat's own row, or in the dock. */
export interface WorkAsks {
  /** The cards each chat's row draws, by run id. */
  here: ReadonlyMap<string, readonly DockCard[]>;
  /** The chats whose cards stand in the dock below. */
  below: ReadonlySet<string>;
  render: (card: DockCard) => React.ReactNode;
  /** Opens the card in the dock with its field focused, in the press itself. */
  answerBelow: (cardId: string) => void;
}

export const WorkAsksContext = createContext<WorkAsks | null>(null);

/**
 * Set on a phone around a card in a chat's row: its answer is typed in the
 * dock, which is laid out for the keyboard. Null draws the field in place.
 */
export const AnswerBelowContext = createContext<(() => void) | null>(null);

/**
 * Told of each answer pressed on a relayed card, so the card stays where it was
 * pressed until the answer is in: what it knows of the sending is its own state.
 */
export const AnsweringContext = createContext<
  ((requestId: string, sent: void | Promise<void>) => void) | null
>(null);
