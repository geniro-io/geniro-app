import type { AgentEvent } from '../adapters/adapter.types';
import type { CompactionMarker } from './compaction-rows';
import type { MappedItem } from './event-to-item';

const NEWS_KINDS = new Set([
  'approval_request',
  'turn_complete',
  'turn_cancelled',
  'error',
]);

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
/**
 * The mark on a row of `kind` a `/compact` turn geniro started writes — the
 * agent's own steps and a script's calls alike — but its ending and a card
 * that waits on the user: housekeeping, never news to the reader.
 *
 * TWIN PARSER: `apps/ui/src/renderer/chats/compaction-payload.ts`'s
 * `writtenByCompaction`.
 */
export function compactionTurnMark(kind: string): { compactionTurn?: true } {
  return NEWS_KINDS.has(kind) ? {} : { compactionTurn: true };
}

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
