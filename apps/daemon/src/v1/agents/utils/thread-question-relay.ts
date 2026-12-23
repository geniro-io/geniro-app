import { asRecord } from './json-util';

/** The thread and request a relayed card's stored `input` answers, or null when it names none. */
export function relayTargetOf(
  input: unknown,
): { threadRunId: string; threadRequestId: string } | null {
  const record = asRecord(input);
  const threadRunId = record?.threadRunId;
  const threadRequestId = record?.threadRequestId;
  return typeof threadRunId === 'string' && typeof threadRequestId === 'string'
    ? { threadRunId, threadRequestId }
    : null;
}
