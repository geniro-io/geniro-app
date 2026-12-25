import type { AgentEvent } from '../adapters/adapter.types';
import type { CompactionMarker } from './compaction-rows';
import type { MappedItem } from './event-to-item';

const NEWS_KINDS = new Set([
  'approval_request',
  'turn_complete',
  'turn_cancelled',
  'error',
]);

function reportsFailure(payload: unknown): boolean {
  if (typeof payload !== 'object' || payload === null) {
    return false;
  }
  const { severity, status } = payload as {
    severity?: unknown;
    status?: unknown;
  };
  return (
    severity === 'warning' ||
    severity === 'error' ||
    status === 'failed' ||
    status === 'cancelled'
  );
}

/**
 * `payload` as written while a `/compact` turn geniro started runs: every row
 * of it — the agent's steps, a script's calls, the threshold notice, the
 * summary — carries `compactionTurn`, housekeeping and never news to the
 * reader, but the user's own message, its ending, a card that waits on the
 * user and a row reporting a failure.
 *
 * TWIN PARSER: `apps/ui/src/renderer/chats/compaction-payload.ts`'s
 * `writtenByCompaction`.
 */
export function withCompactionTurnMark(
  kind: string,
  role: string | null,
  payload: unknown,
): unknown {
  if (
    typeof payload !== 'object' ||
    payload === null ||
    Array.isArray(payload) ||
    role === 'user' ||
    NEWS_KINDS.has(kind) ||
    reportsFailure(payload)
  ) {
    return payload;
  }
  return { ...payload, compactionTurn: true };
}

/** Said of a compaction the user asked for that changed nothing. */
export function abandonedCompactionNotice(
  command: string,
  completed: boolean,
): string {
  return completed
    ? `/${command} produced no summary — the conversation was left as it was.`
    : `/${command} did not finish — the conversation was left as it was.`;
}

/**
 * The rows of a compaction geniro performs ITSELF (`replacesSession`: the
 * agent is asked for a summary, and its next turn opens a fresh session
 * carrying it), for one turn's stream of events.
 *
 * The agent's own messages in that turn are held rather than written: on a
 * completed turn the summary becomes ONE `system` row carrying the compaction
 * marker and `conversationReplaced`, which the transcript collapses like a
 * CLI's own compaction; on any other ending nothing was compacted, so what was
 * held is written as the messages it was.
 *
 * TWIN PARSER: `apps/ui/src/renderer/chats/compaction-payload.ts` reads a
 * compaction row that also carries `conversationReplaced` as a turn that did
 * nothing but compact (`compactionOnlyTurnEnds`), whatever else it holds.
 */
export class CarriedCompactionRows {
  private readonly held: MappedItem[] = [];

  /** Whether `mapped` is held here instead of being written now. */
  holds(event: AgentEvent, mapped: MappedItem | null): boolean {
    if (
      mapped === null ||
      mapped.kind !== 'message' ||
      mapped.role !== 'assistant' ||
      event.parentToolUseId !== undefined
    ) {
      return false;
    }
    this.held.push(mapped);
    return true;
  }

  /**
   * The rows to write ahead of the turn's ending: the summary as the
   * compaction's row when the turn completed with one, else what was held.
   */
  endingRows(
    completed: boolean,
    summary: string | null,
    marker: Omit<CompactionMarker, 'postTokens'>,
  ): MappedItem[] {
    const held = this.held.splice(0);
    if (!completed) {
      return held;
    }
    const text = summary?.trim() ?? '';
    if (text === '') {
      return [];
    }
    return [
      {
        kind: 'system',
        role: null,
        payload: {
          message: text,
          severity: 'info',
          compaction: { ...marker, postTokens: null },
          conversationReplaced: true,
        },
      },
    ];
  }
}
