import { THREAD_QUESTION_CARD } from './geniro-tool';
import { recordOf } from './tool-result-text';

/**
 * A question put again because the user answered it with one of their own.
 *
 * TWIN PARSER: `AskedBack` in `apps/daemon/src/v1/agents/utils/asked-back.ts`,
 * written onto the question row and copied to the card relayed to the manager.
 */
export interface AskedBack {
  /** What the agent says to what the user asked. */
  reply: string;
  /** The team member who says it, by its stored name; null in a chat of one agent. */
  by: string | null;
  /** What the user asked; null when no earlier card of this question holds it. */
  words: string | null;
  /** That earlier card, by its id in its own thread. */
  requestId: string | null;
}

function readText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

/** What a question row's payload, or a relayed card's input, says it came back with. */
export function askedBackOf(record: unknown): AskedBack | null {
  const fields = recordOf(recordOf(record)?.askedBack);
  const reply = readText(fields?.reply);
  return reply === null
    ? null
    : {
        reply,
        by: readText(fields?.by),
        words: readText(fields?.words),
        requestId: readText(fields?.requestId),
      };
}

/** The request cards of a transcript the user answered with a question, by the id each has there. */
export function askedBackCardIds(
  rows: readonly { kind: string; payload?: unknown }[],
): ReadonlySet<string> {
  const asked = new Set<string>();
  const relayIds = new Map<string, string>();
  for (const row of rows) {
    const payload =
      row.kind === 'approval_request' ? recordOf(row.payload) : null;
    if (payload === null) {
      continue;
    }
    const relayed =
      payload.toolName === THREAD_QUESTION_CARD
        ? recordOf(payload.input)
        : null;
    const id = readText(payload.id);
    const threadRequestId = readText(relayed?.threadRequestId);
    if (id !== null && threadRequestId !== null) {
      relayIds.set(threadRequestId, id);
    }
    const earlier = askedBackOf(relayed ?? payload)?.requestId ?? null;
    if (earlier !== null) {
      asked.add(
        relayed === null ? earlier : (relayIds.get(earlier) ?? earlier),
      );
    }
  }
  return asked;
}
