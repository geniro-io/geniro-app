import { describeDaemonError } from '../daemon-api';
import { failureCause } from '../strip-failure';

/** What the composer's strip says about a message that did not go out. */
export interface SendFailure {
  message: string;
  /** The technical text behind `message`, or null when `message` is it. */
  detail: string | null;
}

export const SEND_UNREACHABLE =
  "Couldn't reach Geniro to send this message. It's back in the box.";

export const SEND_TIMED_OUT =
  "Geniro didn't answer in time, so the message may have arrived. It's back in the box; Retry won't send it twice.";

/** A failed send in plain words: the daemon's own sentence, or what a lost connection means. */
export function sendFailureOf(err: unknown): SendFailure {
  const cause = failureCause(err);
  if (cause.kind === 'timeout') {
    return { message: SEND_TIMED_OUT, detail: describeDaemonError(err) };
  }
  if (cause.kind === 'unreachable') {
    return { message: SEND_UNREACHABLE, detail: describeDaemonError(err) };
  }
  return { message: describeDaemonError(err), detail: null };
}
