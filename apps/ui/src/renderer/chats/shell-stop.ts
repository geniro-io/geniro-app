import {
  stripFailureOf,
  type StripMessage,
  stripMessageOf,
} from '../strip-failure';

/** What the daemon answers a Stop with. */
interface ShellKillAnswer {
  killed: boolean;
  reason: string | null;
}

/**
 * Stops one command and says what went wrong with THAT command, or null: a
 * refusal the daemon gave in words, or a failed call. The caller puts it where
 * the command is shown — the open output window, or the strip of the list.
 */
export async function shellStopFailure(
  kill: () => Promise<ShellKillAnswer>,
  command: string,
): Promise<StripMessage | null> {
  try {
    const answer = await kill();
    return !answer.killed && answer.reason !== null
      ? `${command}: ${answer.reason}`
      : null;
  } catch (err: unknown) {
    return stripFailureOf(err, { action: `stop ${command}` });
  }
}

export function shellStopText(failure: StripMessage): string {
  return stripMessageOf(failure).message;
}

/**
 * Throws a Stop's failure for the confirmation it was pressed in, which keeps
 * it on screen above any popover listing the command.
 */
export function refuseShellStop(failure: StripMessage | null): void {
  if (failure !== null) {
    throw new Error(shellStopText(failure));
  }
}
