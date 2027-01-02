import { formatClockTime, formatDayAndClock } from './relative-time';
import { recordOf } from './tool-result-text';

/** Why a permission is over: the user took it back, or its time ran out. */
export type PermissionOver = 'user' | 'time';

/** What the user allowed a thread through the manager, as the thread's own row keeps it. */
export interface ThreadPermission {
  words: string;
  until: string;
  ended: PermissionOver | null;
}

/** The manager's row: how many threads the user just let go on without them. */
export interface PermissionGiven {
  threads: number;
  until: string;
}

/** The manager's row: for how many threads that is over, and for which, when it is one. */
export interface PermissionEnded {
  threads: number;
  title: string | null;
  by: PermissionOver;
  /** The user had ended it, and its server did not hear before the time ran out. */
  unheard: boolean;
}

const overOf = (value: unknown): PermissionOver | null =>
  value === 'user' || value === 'time' ? value : null;

/**
 * TWIN PARSER: `ThreadPermission` in `apps/daemon/src/v1/agents/chat.types.ts`,
 * carried by a `threadMessages` entry.
 */
export function readThreadPermission(value: unknown): ThreadPermission | null {
  const { words, until, ended } = recordOf(value) ?? {};
  return typeof words === 'string' && typeof until === 'string'
    ? { words, until, ended: overOf(ended) }
    : null;
}

/** TWIN PARSER: `HostRowWire.permissionGiven` in `apps/daemon/src/v1/agents/chat.types.ts`. */
export function readPermissionGiven(payload: unknown): PermissionGiven | null {
  const { threads, until } = recordOf(recordOf(payload)?.permissionGiven) ?? {};
  return typeof threads === 'number' && typeof until === 'string'
    ? { threads, until }
    : null;
}

/** TWIN PARSER: `HostRowWire.permissionEnded` in `apps/daemon/src/v1/agents/chat.types.ts`. */
export function readPermissionEnded(payload: unknown): PermissionEnded | null {
  const { threads, title, by, unheard } =
    recordOf(recordOf(payload)?.permissionEnded) ?? {};
  const over = overOf(by);
  return typeof threads === 'number' && over !== null
    ? {
        threads,
        title: typeof title === 'string' ? title : null,
        by: over,
        unheard: unheard === true,
      }
    : null;
}

const DAY_MS = 24 * 60 * 60_000;

/** "8:00 AM" within a day of `from`, where the hour alone is plain; else with its day. */
export function untilWords(until: string, from: number): string {
  return Date.parse(until) - from < DAY_MS
    ? formatClockTime(until)
    : formatDayAndClock(until, from);
}
