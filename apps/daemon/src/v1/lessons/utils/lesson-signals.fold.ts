import type { GoalStatus } from '../../agents/chat.types';
import type { ItemKind } from '../../runs/runs.types';
import type { LessonSignal } from '../lessons.types';

/** One stored item as the fold reads it: its payload still the stored JSON text. */
export interface LessonSignalItem {
  seq: number;
  kind: ItemKind;
  role: string | null;
  payload: string;
}

/** A goal closed unmet, at the stretch row it is placed on. */
export interface LessonSignalGoal {
  number: number;
  text: string;
  status: GoalStatus;
  evidence: string | null;
  seq: number;
}

/** A disagreement an agent flagged, at the row its flag was raised on. */
export interface LessonSignalDisagreement {
  summary: string;
  seq: number;
}

export const UNMET_GOAL_STATUSES: ReadonlySet<GoalStatus> = new Set([
  'not_achieved',
  'dropped',
]);

/** The item kinds the fold reads; a caller may page only these. */
export const LESSON_SIGNAL_ITEM_KINDS: ItemKind[] = [
  'tool_call',
  'tool_result',
  'approval_verdict',
  'thread_outcome',
  'stage_change',
  'report_findings',
  'team_note',
];

const EXCERPT_MAX_CHARS = 200;

/**
 * The learning signals in one stretch of a thread, oldest first — what a
 * reflection is offered on and what its brief points it at. Model-free: it
 * reads only what the items state.
 *
 * - `user_correction`: a disagreement of the user's the agent flagged with
 *   `flag_issue`, which judged the message as it answered it.
 * - `approval_refused`: an approval the user declined.
 * - `error_then_success`: a failed tool result whose tool later succeeded.
 * - `outcome_failed`: a recorded outcome of `failed` or `partial`.
 * - `stage_reopened`: a team stage moved back.
 * - `review_finding`: a code review's findings.
 * - `pitfall_note`: a team note recording a trap the team hit.
 * - `goal_unmet`: a goal closed `not_achieved` or `dropped`, at the row the
 *   caller placed it on.
 */
export function foldLessonSignals(
  items: readonly LessonSignalItem[],
  options: {
    unmetGoals?: readonly LessonSignalGoal[];
    disagreements?: readonly LessonSignalDisagreement[];
  } = {},
): LessonSignal[] {
  const fold = new LessonSignalFold();
  fold.add(items);
  return fold.finish(options.unmetGoals, options.disagreements);
}

/** {@link foldLessonSignals} fed a page at a time, so a long stretch is never held whole. */
export class LessonSignalFold {
  private readonly signals: LessonSignal[] = [];
  private readonly failedTools = new Map<
    string,
    { seq: number; excerpt: string }
  >();
  private readonly callNames = new Map<string, string>();

  /** The stretch's next items, in seq order. */
  add(items: readonly LessonSignalItem[]): void {
    const { signals, failedTools, callNames } = this;
    for (const item of items) {
      const payload = parsePayload(item.payload);
      switch (item.kind) {
        case 'tool_call': {
          const id = stringField(payload, 'id');
          const name = stringField(payload, 'name');
          if (id !== null && name !== null) {
            callNames.set(id, name);
          }
          break;
        }
        case 'approval_verdict':
          if (payload?.allow === false) {
            signals.push({
              kind: 'approval_refused',
              seq: item.seq,
              excerpt: excerpt(
                stringField(payload, 'answer') ?? 'An approval was declined',
              ),
            });
          }
          break;
        case 'tool_result': {
          const name = resultToolName(payload, callNames);
          if (name === null) {
            break;
          }
          if (payload?.isError === true) {
            if (!failedTools.has(name)) {
              failedTools.set(name, {
                seq: item.seq,
                excerpt: excerpt(`${name}: ${resultText(payload.result)}`),
              });
            }
            break;
          }
          const failed = failedTools.get(name);
          if (failed !== undefined) {
            failedTools.delete(name);
            signals.push({ kind: 'error_then_success', ...failed });
          }
          break;
        }
        case 'thread_outcome': {
          const kind = stringField(payload, 'kind');
          if (kind === 'failed' || kind === 'partial') {
            signals.push({
              kind: 'outcome_failed',
              seq: item.seq,
              excerpt: excerpt(
                `${kind}: ${stringField(payload, 'summary') ?? ''}`.trim(),
              ),
            });
          }
          break;
        }
        case 'stage_change':
          if (stringField(payload, 'action') === 'reopen') {
            signals.push({
              kind: 'stage_reopened',
              seq: item.seq,
              excerpt: excerpt(
                `${stringField(payload, 'stageTitle') ?? 'A stage'}: ${stringField(payload, 'text') ?? ''}`,
              ),
            });
          }
          break;
        case 'report_findings': {
          const findings = Array.isArray(payload?.findings)
            ? payload.findings.length
            : 0;
          if (findings > 0) {
            signals.push({
              kind: 'review_finding',
              seq: item.seq,
              excerpt: `A review reported ${findings} finding${findings === 1 ? '' : 's'}`,
            });
          }
          break;
        }
        case 'team_note':
          if (stringField(payload, 'kind') === 'pitfall') {
            signals.push({
              kind: 'pitfall_note',
              seq: item.seq,
              excerpt: excerpt(stringField(payload, 'text') ?? ''),
            });
          }
          break;
        default:
          break;
      }
    }
  }

  /** The stretch's signals, its unmet goals and flagged disagreements among them, oldest first. */
  finish(
    unmetGoals: readonly LessonSignalGoal[] = [],
    disagreements: readonly LessonSignalDisagreement[] = [],
  ): LessonSignal[] {
    const { signals } = this;
    for (const { seq, summary } of disagreements) {
      signals.push({ kind: 'user_correction', seq, excerpt: excerpt(summary) });
    }
    for (const goal of unmetGoals) {
      signals.push({
        kind: 'goal_unmet',
        seq: goal.seq,
        excerpt: excerpt(
          `${goal.status} g${goal.number}: ${goal.text}${goal.evidence === null ? '' : ` — ${goal.evidence}`}`,
        ),
      });
    }
    return signals.sort((a, b) => a.seq - b.seq);
  }
}

function parsePayload(text: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function stringField(
  payload: Record<string, unknown> | null,
  key: string,
): string | null {
  const value = payload?.[key];
  return typeof value === 'string' ? value : null;
}

function resultToolName(
  payload: Record<string, unknown> | null,
  callNames: ReadonlyMap<string, string>,
): string | null {
  const own = stringField(payload, 'name');
  if (own !== null) {
    return own;
  }
  const callId = stringField(payload, 'id');
  return callId === null ? null : (callNames.get(callId) ?? null);
}

function resultText(result: unknown): string {
  if (typeof result === 'string') {
    return result;
  }
  try {
    return JSON.stringify(result) ?? '';
  } catch {
    return '';
  }
}

function excerpt(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  const chars = [...line];
  return chars.length <= EXCERPT_MAX_CHARS
    ? line
    : `${chars.slice(0, EXCERPT_MAX_CHARS - 1).join('')}…`;
}
