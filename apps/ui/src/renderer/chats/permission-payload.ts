import { formatClockTime, formatDayAndClock } from './relative-time';
import { recordOf } from './tool-result-text';

const PERMITS = ['recommended', 'merge'] as const;
export type Permit = (typeof PERMITS)[number];

/** What the user allowed a thread through the manager, as the thread's own row keeps it. */
export interface ThreadPermission {
  words: string;
  until: string;
  /** The user took it back. */
  ended: boolean;
}

/** The manager's row: how many threads the user's words just allowed something. */
export interface PermissionGiven {
  threads: number;
  until: string;
  allows: Permit[];
}

/**
 * TWIN PARSER: `ThreadPermission` in `apps/daemon/src/v1/agents/chat.types.ts`,
 * carried by a `threadMessages` entry.
 */
export function readThreadPermission(value: unknown): ThreadPermission | null {
  const { words, until, ended } = recordOf(value) ?? {};
  return typeof words === 'string' && typeof until === 'string'
    ? { words, until, ended: ended === true }
    : null;
}

/** TWIN PARSER: `HostRowWire.permissionGiven` in `apps/daemon/src/v1/agents/chat.types.ts`. */
export function readPermissionGiven(payload: unknown): PermissionGiven | null {
  const { threads, until, allows } =
    recordOf(recordOf(payload)?.permissionGiven) ?? {};
  return typeof threads === 'number' &&
    typeof until === 'string' &&
    Array.isArray(allows)
    ? { threads, until, allows: PERMITS.filter((one) => allows.includes(one)) }
    : null;
}

const DAY_MS = 24 * 60 * 60_000;

/** "8:00 AM" within a day of `from`, where the hour alone is plain; else with its day. */
export function untilWords(until: string, from: number): string {
  return Date.parse(until) - from < DAY_MS
    ? formatClockTime(until)
    : formatDayAndClock(until, from);
}

/** What is allowed, in a few words. */
export function allowsPhrase(allows: readonly Permit[]): string {
  const words = [
    ...(allows.includes('merge') ? ['merge once checks pass'] : []),
    ...(allows.includes('recommended') ? ['take the recommended answer'] : []),
  ].join(' · ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}
