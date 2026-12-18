import { payloadString } from './transcript-payload';

/**
 * A call id in words: `call-10` → `Call 10`. An id not of the broker's shape is
 * returned as it is rather than guessed at.
 */
export function callTitle(callId: string): string {
  const match = /^call-(\d+)$/.exec(callId);
  return match === null ? callId : `Call ${match[1]}`;
}

/**
 * A `call_started` row's title as the daemon serves it, written from the
 * brief when the caller sent none (`callStartedTitle` in the daemon's
 * `utils/call-title.ts`); null when there is none, so the row names its agents.
 */
export function startedCallTitle(payload: unknown): string | null {
  return payloadString(payload, 'title') || null;
}
