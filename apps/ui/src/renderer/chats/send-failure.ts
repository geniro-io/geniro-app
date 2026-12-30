import { describeDaemonError } from '../daemon-api';
import { failureCause } from '../strip-failure';

/** What the composer's strip says about a message that did not go out. */
export interface SendFailure {
  message: string;
  /** The technical text behind `message`, or null when `message` is it. */
  detail: string | null;
}

/** Where a message that did not go out is still held. */
export type UnsentPlace = 'box' | 'queue' | 'card' | 'verdict';

export const SEND_UNREACHABLE: Record<UnsentPlace, string> = {
  box: "Couldn't reach Geniro to send this message. It's still in the box.",
  queue:
    "Couldn't reach Geniro to send a queued message. It's still in the queue.",
  card: "Couldn't reach Geniro to send this message. It's still on the card.",
  verdict:
    "Couldn't reach Geniro, so your answer may not have been sent. Press it again; it won't count twice.",
};

export const SEND_TIMED_OUT: Record<UnsentPlace, string> = {
  box: "Geniro didn't answer in time, so the message may have arrived. It's still in the box; Retry won't send it twice.",
  queue:
    "Geniro didn't answer in time, so a queued message may have arrived. It's still in the queue; sending it again won't deliver it twice.",
  card: "Geniro didn't answer in time, so the message may have arrived. It's still on the card; sending it again won't deliver it twice.",
  verdict:
    "Geniro didn't answer in time, so your answer may have arrived. Press it again; it won't count twice.",
};

/** A Retry pressed over something else than the message that failed. */
export const CHANGED_SINCE: SendFailure = {
  message:
    'Your first version may have arrived, so this one was not sent. Send it if you want it as a second message.',
  detail: null,
};

/** A failed send in plain words: the daemon's own sentence, or what a lost connection means. */
export function sendFailureOf(
  err: unknown,
  place: UnsentPlace = 'box',
): SendFailure {
  const cause = failureCause(err);
  if (cause.kind === 'timeout') {
    return { message: SEND_TIMED_OUT[place], detail: describeDaemonError(err) };
  }
  if (cause.kind === 'unreachable') {
    return {
      message: SEND_UNREACHABLE[place],
      detail: describeDaemonError(err),
    };
  }
  return { message: describeDaemonError(err), detail: null };
}
