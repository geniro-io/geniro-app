import {
  reasoningRunFoldKey,
  type ReasoningRunPiece,
  withReasoningRuns,
} from './reasoning-runs';
import { teamNotesFoldKey } from './team-note-payload';
import {
  isCardEntry,
  type ToolGroupEntry,
  type TranscriptEntry,
} from './transcript-groups';
import {
  isLiftedPair,
  toolSegments,
  withWorkRuns,
  workRunFoldKey,
} from './work-runs';

/**
 * The thread-memory keys of every fold a reader would open, outermost first,
 * to see the row at `seq` — read off the transcript's own structure, so a fold
 * is opened because the row IS in it, never because its seqs happen to span
 * the row's (two delegates of one fan-out interleave theirs). Empty when the
 * row is drawn in no fold, or the transcript does not hold it.
 *
 * TWIN of the memory keys the folds read: `work:<first call id>`
 * (`WorkRunLine`, a stretch of several groups), `tools:<id>` (`GroupedTools`,
 * one per run of plain calls between lifted ones), `tool:<call item id>`
 * (`ToolRow`), `thinking:<item id>` (`ThinkingDisclosure`),
 * `thinking-run:<first item id>` (`ReasoningRunFold`, `reasoning-runs.ts`),
 * `notes-run:<first note's row id>` (`TeamNotesRun`),
 * `subagent:<block id>` (`SubagentBlock`), `call:<block id>` (`CallBlock`).
 */
export function foldsHolding(
  entries: readonly TranscriptEntry[],
  seq: number,
): string[] {
  for (const piece of withWorkRuns(withReasoningRuns(entries))) {
    if (piece.type === 'work-run') {
      for (const step of piece.steps) {
        const found = foldsOfPiece(step, seq);
        if (found !== null) {
          return [workRunFoldKey(piece), ...found];
        }
      }
      continue;
    }
    const found = foldsOfPiece(piece, seq);
    if (found !== null) {
      return found;
    }
  }
  return [];
}

function foldsOfPiece(piece: ReasoningRunPiece, seq: number): string[] | null {
  if (piece.type === 'reasoning-run') {
    return piece.entries.some((entry) => entry.item.seq === seq)
      ? [reasoningRunFoldKey(piece)]
      : null;
  }
  return foldsIn(piece, seq);
}

function foldsIn(entry: TranscriptEntry, seq: number): string[] | null {
  if (entry.type === 'item') {
    if (entry.item.seq !== seq) {
      return null;
    }
    return entry.item.kind === 'reasoning' ? [`thinking:${entry.item.id}`] : [];
  }
  if (entry.type === 'tools') {
    return foldsInTools(entry, seq);
  }
  if (entry.type === 'team-notes') {
    return entry.notes.some((note) => note.seq === seq)
      ? [teamNotesFoldKey(entry.id)]
      : null;
  }
  if (isCardEntry(entry)) {
    return entry.seq === seq ? [] : null;
  }
  const inner = foldsHolding(entry.entries, seq);
  if (inner.length === 0 && !holds(entry.entries, seq)) {
    return null;
  }
  if (entry.type === 'subagent-block') {
    return [`subagent:${entry.id}`, ...inner];
  }
  if (entry.type === 'call-block') {
    return [`call:${entry.id}`, ...inner];
  }
  return inner;
}

/** Whether a row at `seq` is drawn among `entries`, in a fold or not. */
function holds(entries: readonly TranscriptEntry[], seq: number): boolean {
  return entries.some((entry) => foldsIn(entry, seq) !== null);
}

/** A tool group draws its plain calls in segments, each its own fold keyed by its first call. */
function foldsInTools(group: ToolGroupEntry, seq: number): string[] | null {
  for (const segment of toolSegments(group)) {
    const pair = segment.pairs.find(
      (each) => each.call.seq === seq || each.result?.seq === seq,
    );
    if (pair !== undefined) {
      return isLiftedPair(pair)
        ? []
        : [`tools:${segment.id}`, `tool:${pair.call.id}`];
    }
  }
  return null;
}
