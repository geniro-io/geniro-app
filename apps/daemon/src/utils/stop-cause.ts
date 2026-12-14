import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { Logger } from '@nestjs/common';

import { DAEMON_STOP_CAUSE_NAME } from './handshake';

/**
 * Why the UI stopped the previous daemon, as it wrote it down.
 *
 * TWIN PARSER: the UI's `DaemonStopCause` in `apps/ui/src/main/daemon-pidfile.ts`
 * is what `writeStopCause` writes; a word this list does not hold reads as
 * `unknown`.
 */
export const DAEMON_STOP_CAUSES = [
  'quit',
  'self-update',
  'restart',
  'crash',
] as const;
export type DaemonStopCause = (typeof DAEMON_STOP_CAUSES)[number];

/** Why a turn found `running` at boot stopped — `unknown` when nobody said. */
export type InterruptCause = DaemonStopCause | 'unknown';

const INTERRUPT_CAUSES: readonly InterruptCause[] = [
  ...DAEMON_STOP_CAUSES,
  'unknown',
];

/** Each cause as the clause a person reads in the transcript and on the board. */
const INTERRUPT_CAUSE_CLAUSE: Record<InterruptCause, string> = {
  quit: 'the app was quit',
  'self-update': 'the app was updated',
  restart: 'the daemon was restarted',
  crash: 'the daemon crashed',
  unknown: 'the daemon stopped unexpectedly',
};

/**
 * Whether work cut off by this cause may be continued with no one looking: a
 * team run by the daemon itself, a board card by its autopilot.
 *
 * Only a stop the app made on purpose and recorded: after a crash, or a stop
 * nobody announced, the agent may have been halfway through an edit, and
 * re-sending the brief would repeat it, so a team run waits for the user's
 * choice instead.
 */
export function resumesUnattended(
  cause: InterruptCause,
): cause is 'quit' | 'self-update' | 'restart' {
  return cause === 'quit' || cause === 'self-update' || cause === 'restart';
}

/**
 * Whether both the stop and what follows it happen with nobody acting: an
 * update or a restart. Only then is a chat's cut-off turn continued by the
 * daemon itself, in the same session, and only then is a team call the daemon
 * already continued once failed rather than continued again — after a quit or
 * a crash the user's own relaunch or choice continues it, so no loop runs by
 * itself.
 */
export function continuesUnattended(
  cause: InterruptCause,
): cause is 'self-update' | 'restart' {
  return cause === 'self-update' || cause === 'restart';
}

export function interruptCauseClause(
  cause: InterruptCause,
  detail: string | null = null,
): string {
  const clause = INTERRUPT_CAUSE_CLAUSE[cause];
  return detail === null ? clause : `${clause} (${detail})`;
}

/** Why the armed autopilot leaves a card alone after its run was cut off. */
export function interruptedReason(cause: InterruptCause, step: string): string {
  return `${interruptCauseClause(cause)} while its agent was working — check the worktree, then ${step} to continue`;
}

/** Read a cause back off a stored row; anything else is `unknown`. */
export function parseInterruptCause(value: unknown): InterruptCause {
  return INTERRUPT_CAUSES.find((cause) => cause === value) ?? 'unknown';
}

/**
 * Read and remove the UI's note of why the previous daemon stopped.
 *
 * Removed whatever it said, so it can describe one stop only. A missing,
 * unreadable or undeletable note is `unknown` — the honest answer for a
 * SIGKILL or a power cut, which leave no note.
 */
export function consumeStopCause(userDataDir: string): InterruptCause {
  const path = join(userDataDir, DAEMON_STOP_CAUSE_NAME);
  const written = readStopCauseNote(path);
  if (written === null) {
    return 'unknown';
  }
  try {
    rmSync(path, { force: true });
  } catch (err) {
    // A note that stays would label the NEXT unannounced stop with this cause,
    // so none is trusted: `unknown` can only ever hold a card, never resume one.
    new Logger('StopCause').error(
      `could not remove ${path} — treating the previous stop as unknown: ${err instanceof Error ? err.message : String(err)}`,
    );
    return 'unknown';
  }
  return parseInterruptCause(written);
}

/**
 * The cause the UI wrote for the stop now under way, left in place for the
 * next boot to consume. The UI writes it before it signals the daemon.
 */
export function peekStopCause(userDataDir: string): InterruptCause {
  const written = readStopCauseNote(join(userDataDir, DAEMON_STOP_CAUSE_NAME));
  return written === null ? 'unknown' : parseInterruptCause(written);
}

function readStopCauseNote(path: string): string | null {
  try {
    return readFileSync(path, 'utf8').trim();
  } catch {
    return null;
  }
}
