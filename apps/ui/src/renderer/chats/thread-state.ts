import type { ThreadAttention } from '../components/thread-labels';
import { isWorkingFilterStatus, type RunStatusKind } from './run-status';

/** The words of a thread whose reply the manager awaits: a state only the board knows. */
export const AWAITING_REPLY_TEXT = 'Awaiting reply';

/** What a surface knows of one thread: its display status, and what only the command center's board knows of it. */
export interface ThreadStateReading {
  /** The thread's display status: `runRowStatus` over its row, or the open thread's live reading. */
  status: RunStatusKind;
  /** Its board card waits on the user with no question of its own run open. */
  waitsOnUser?: boolean;
  /** Its board card is Done, or it recorded how it ended. */
  finished?: boolean;
  /** The manager waits on its reply to a message. */
  awaitingReply?: boolean;
  /** Nothing moved in it for a day and more. */
  inactive?: boolean;
}

/** What a thread's state chip names: a run status, or a state only the board knows. */
export type ThreadStateKind =
  RunStatusKind | 'awaiting-reply' | 'waiting-on-you';

export interface ThreadState {
  /** The band and the chip's tone. */
  attention: ThreadAttention;
  /**
   * Counted under Working on every surface: it works, or waits on a command,
   * a monitor, a script call or a sub-agent it started itself.
   */
  working: boolean;
  kind: ThreadStateKind;
}

/**
 * The one reading of where a thread stands, for the chat list and its Working
 * count, the thread header, the command center's cards, bands and legend, and
 * its Threads working panel. A thread that waits on a command or a monitor of
 * its own works: it is counted under Working and is never Done while that
 * runs, whatever the board's column says.
 */
export function threadStateOf(reading: ThreadStateReading): ThreadState {
  const { status } = reading;
  if (status === 'failed') {
    return { attention: 'blocked', working: false, kind: 'failed' };
  }
  if (status === 'needs-input') {
    return { attention: 'question', working: false, kind: 'needs-input' };
  }
  if (isWorkingFilterStatus(status)) {
    return { attention: 'working', working: true, kind: status };
  }
  if (reading.waitsOnUser === true) {
    return { attention: 'question', working: false, kind: 'waiting-on-you' };
  }
  if (reading.finished === true) {
    return {
      attention: 'done',
      working: false,
      kind: status === 'monitor-stopped' ? status : 'completed',
    };
  }
  if (reading.awaitingReply === true) {
    return { attention: 'quiet', working: false, kind: 'awaiting-reply' };
  }
  return {
    attention: reading.inactive === true ? 'inactive' : 'quiet',
    working: false,
    kind: status,
  };
}
