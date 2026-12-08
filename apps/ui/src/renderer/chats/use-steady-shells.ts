import { useEffect, useReducer, useRef } from 'react';

import type { ShellRun } from './shell-activity';

/** How long a foreground command runs before the shelf counts it. */
export const SHORT_COMMAND_MS = 1500;

/** How long after the chip first draws a command counts as already running. */
const OPENING_MS = 3000;

/** How long the shelf keeps the last commands it showed once they all end. */
export const SHELLS_LINGER_MS = 1200;

/**
 * The commands the shelf's Terminals chip shows: a background one at once, a
 * foreground one that starts once the thread is open only once it has run
 * {@link SHORT_COMMAND_MS}, timed from when this window first saw it (the
 * daemon's clock can differ from a phone's).
 * The last list it showed stays {@link SHELLS_LINGER_MS} after they all end, so
 * a run of short commands neither flashes the chip nor blinks it between
 * longer ones.
 */
export function useSteadyShells(
  shells: readonly ShellRun[],
): readonly ShellRun[] {
  const [, rerender] = useReducer((tick: number) => tick + 1, 0);
  const firstSeen = useRef(new Map<string, number>());
  const drawnSince = useRef<number | null>(null);
  const lastShown = useRef<{ shells: readonly ShellRun[]; at: number } | null>(
    null,
  );
  const now = Date.now();
  drawnSince.current ??= now;
  const opening = now - drawnSince.current < OPENING_MS;
  for (const shell of shells) {
    if (!firstSeen.current.has(shell.id)) {
      // What the thread's own reads find as it opens was already running.
      firstSeen.current.set(shell.id, opening ? now - SHORT_COMMAND_MS : now);
    }
  }
  for (const id of firstSeen.current.keys()) {
    if (!shells.some((shell) => shell.id === id)) {
      firstSeen.current.delete(id);
    }
  }
  const lasting = shells.filter(
    (shell) =>
      shell.background ||
      now - (firstSeen.current.get(shell.id) ?? now) >= SHORT_COMMAND_MS,
  );
  if (lasting.length > 0) {
    lastShown.current = { shells: lasting, at: now };
  }
  const lingering =
    lasting.length === 0 &&
    lastShown.current !== null &&
    now - lastShown.current.at < SHELLS_LINGER_MS;
  const shown = lingering ? lastShown.current!.shells : lasting;

  const waits = shells
    .filter((shell) => !lasting.includes(shell))
    .map(
      (shell) => SHORT_COMMAND_MS - (now - firstSeen.current.get(shell.id)!),
    );
  if (lingering) {
    waits.push(SHELLS_LINGER_MS - (now - lastShown.current!.at));
  }
  const nextChange =
    waits.length === 0 ? null : Math.max(0, Math.min(...waits));
  useEffect(() => {
    if (nextChange === null) {
      return;
    }
    const timer = setTimeout(rerender, nextChange + 1);
    return () => clearTimeout(timer);
  });
  return shown;
}
