import { payloadString } from './transcript-payload';

/** The code the broker puts ahead of a call's reason, for agents to branch on. */
const CALL_ERROR_CODE = /^[A-Z][A-Z_]+(?:\[[a-z_]+\])?: /;

/** A failure in words, with the raw text behind it when the words leave any of it out. */
export interface PlainError {
  text: string;
  detail: string | null;
  /** The call that failed, when its envelope names it. */
  callId?: string;
}

/** Why an agent call failed, out of the error its result carries: the reason without its code. */
export function callErrorOf(error: string): PlainError {
  const reason = error.replace(CALL_ERROR_CODE, '').trim();
  return reason === '' || reason === error
    ? { text: error, detail: null }
    : { text: reason, detail: error };
}

/** What a cancel says when nobody gave a reason. TWIN PARSER: `toEnvelope` in the daemon's `call-broker.service.ts`. */
const NO_STOP_REASON = 'the callee turn was cancelled';

/** Who or what stopped a call, out of the error its result carries, or null when it says no more than that it stopped. */
export function callStopReasonOf(error: string | null): string | null {
  const reason = callErrorOf(error ?? '').text.replace(/^interrupted — /, '');
  return reason === '' || reason === NO_STOP_REASON ? null : reason;
}

/**
 * Why an agent call failed, and which one, out of the JSON envelope its tool
 * answers with, or null for a message that is no such envelope.
 *
 * TWIN PARSER: the `error` arm of `CallEnvelope` in
 * `apps/daemon/src/v1/teams/teams.types.ts` and `calleeFailedEnvelopeError` in
 * `apps/daemon/src/v1/teams/utils/callee-failure.ts`.
 */
export function callFailureOf(
  message: string,
): { reason: string; callId: string | null } | null {
  if (!message.startsWith('{')) {
    return null;
  }
  let value: unknown;
  try {
    value = JSON.parse(message);
  } catch {
    return null;
  }
  const error =
    payloadString(value, 'status') === 'error'
      ? payloadString(value, 'error')
      : null;
  return error === null || error.trim() === ''
    ? null
    : {
        reason: callErrorOf(error).text,
        callId: payloadString(value, 'call_id'),
      };
}
