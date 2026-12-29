import { liveRowKind } from './live-row';
import type { ReasoningRun, ReasoningRunPiece } from './reasoning-runs';
import { liftedToolElementOf } from './tool-pair-element';
import {
  isNotSent,
  type ItemEntry,
  type ToolGroupEntry,
  type ToolPair,
} from './transcript-groups';

export type WorkStep = ToolGroupEntry | ReasoningRun | ItemEntry;

/**
 * One stretch of a turn's work, drawn as a single fold: its tool groups, the
 * file changes lifted out of them and the reasoning between them.
 */
export interface WorkRun {
  type: 'work-run';
  /** The first call's id, stable while the stretch grows. */
  id: string;
  steps: WorkStep[];
}

export function workRunFoldKey(run: WorkRun): string {
  return `work:${run.id}`;
}

export function workRunPairs(run: WorkRun): ToolPair[] {
  return run.steps.flatMap((step) => (step.type === 'tools' ? step.pairs : []));
}

export function isLiftedPair(pair: ToolPair): boolean {
  return !isNotSent(pair) && liftedToolElementOf(pair) !== null;
}

/** A tool group cut at the calls it lifts out, each of those a group of its own. */
export function toolSegments(group: ToolGroupEntry): ToolGroupEntry[] {
  if (!group.pairs.some(isLiftedPair)) {
    return [group];
  }
  const segments: ToolGroupEntry[] = [];
  let run: ToolPair[] = [];
  const flush = (): void => {
    if (run.length > 0) {
      segments.push({ ...group, id: run[0]!.call.id, pairs: run });
      run = [];
    }
  };
  for (const pair of group.pairs) {
    if (!isLiftedPair(pair)) {
      run.push(pair);
      continue;
    }
    flush();
    segments.push({ ...group, id: pair.call.id, pairs: [pair] });
  }
  flush();
  return segments;
}

function isReasoningPiece(
  piece: ReasoningRunPiece | { type: string },
): piece is ReasoningRun | ItemEntry {
  if (piece.type === 'reasoning-run') {
    return true;
  }
  if (piece.type !== 'item') {
    return false;
  }
  const entry = piece as ItemEntry;
  return (
    entry.item.kind === 'reasoning' &&
    entry.continuedIn === undefined &&
    liveRowKind(entry.item.payload) === null
  );
}

function sameThread(a: ToolGroupEntry, b: ToolGroupEntry): boolean {
  return a.memberId === b.memberId && a.parentToolUseId === b.parentToolUseId;
}

/**
 * Folds each stretch of work into one {@link WorkRun}. A lifted call, a message,
 * a card or a call ends a stretch; a stretch of one group or one file change is
 * left as it is, since it is its own line.
 */
export function withWorkRuns<T extends { type: string }>(
  pieces: readonly T[],
): (T | ToolGroupEntry | WorkRun)[] {
  const out: (T | ToolGroupEntry | WorkRun)[] = [];
  let steps: WorkStep[] = [];
  let tools: ToolGroupEntry[] = [];
  let after: (ReasoningRun | ItemEntry)[] = [];
  const flush = (): void => {
    if (tools.length > 1) {
      out.push({ type: 'work-run', id: tools[0]!.id, steps });
    } else if (tools.length === 1) {
      out.push(tools[0]!);
    }
    out.push(...(after as unknown as T[]));
    steps = [];
    tools = [];
    after = [];
  };
  for (const piece of pieces) {
    if (tools.length > 0 && isReasoningPiece(piece)) {
      after.push(piece);
      continue;
    }
    if (piece.type !== 'tools') {
      flush();
      out.push(piece);
      continue;
    }
    for (const segment of toolSegments(piece as unknown as ToolGroupEntry)) {
      if (segment.pairs.some(isLiftedPair)) {
        flush();
        out.push(segment);
        continue;
      }
      if (tools.length > 0 && !sameThread(tools[0]!, segment)) {
        flush();
      }
      steps.push(...after, segment);
      tools.push(segment);
      after = [];
    }
  }
  flush();
  return out;
}
