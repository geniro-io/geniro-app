import { ConflictException } from '@packages/common';

export function queuedBehind(why: string): string {
  return `${why} — your message goes out as soon as that is done`;
}

export function runBusy(why: string): ConflictException {
  return new ConflictException('RUN_BUSY', queuedBehind(why));
}

/** The refusal of a command geniro carries out itself while a turn is running. */
export function commandNeedsIdle(name: string): ConflictException {
  return new ConflictException(
    'RUN_BUSY',
    `/${name} needs the agent to be idle — wait for this turn to finish`,
  );
}

/** The refusal of a queued message that would retire a card the user has yet to answer. */
export function awaitsAnswer(): ConflictException {
  return new ConflictException(
    'RUN_AWAITS_ANSWER',
    'a card is waiting for your answer — your message goes out after it',
  );
}
