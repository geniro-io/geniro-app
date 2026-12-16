import { withCarriedContext } from '../../utils/carried-context';

/**
 * Completed tool calls in a row, with the conversation past its threshold and
 * the agent saying nothing between them, before a compaction stops waiting for
 * the agent to speak and goes ahead at a call's end.
 */
export const COMPACTION_SPEECH_PATIENCE = 3;

/** How many finished calls are handed over, newest last. */
export const MAX_UNSEEN_CALLS = 5;

const MAX_HANDED_OVER_CHARS = 4_000;

/** What goes on in the same session when a compaction could not be done. */
export const CARRY_ON_PROMPT =
  'Carry on with your task from exactly where you were. Nothing about the task has changed.';

/** A tool call that ended and that the agent has not spoken since. */
export interface AcpFinishedCall {
  name: string | null;
  input: unknown;
  result: unknown;
  isError: boolean;
}

/**
 * The summary request. cursor-agent forgets the result of a call that ended
 * right before its prompt was cancelled (measured on 2026.12.14-b001b4d: the
 * model reads that call as interrupted), so those results are restated.
 */
export function compactionSummaryPrompt(
  summaryPrompt: string,
  unseen: readonly AcpFinishedCall[],
): string {
  if (unseen.length === 0) {
    return summaryPrompt;
  }
  return [
    summaryPrompt,
    '',
    'The calls below finished, even where this conversation shows them as ' +
      'interrupted. Put what they did and returned into the summary:',
    ...unseen.map(
      (call) =>
        `- ${call.name ?? 'tool call'} ${clip(call.input)} ${call.isError ? 'failed' : 'returned'}: ${clip(call.result)}`,
    ),
  ].join('\n');
}

/** The prompt that opens the session the summary is carried into. */
export function compactionContinuationPrompt(turn: {
  summary: string;
  /** The prompt the turn opened with. */
  task: string;
  /** Messages the agent was already given during the turn. */
  delivered: readonly string[];
  /** Messages that arrived while it was being compacted. */
  waiting: readonly string[];
}): string {
  const parts = [
    'You are in the middle of this task. Carry on from where the summary ' +
      'leaves off: do not start over, and do not repeat what it says is done.',
    `The task, as it was given to you:\n\n${turn.task}`,
  ];
  if (turn.delivered.length > 0) {
    parts.push(
      `Messages you were sent while working on it, already in the summary:\n\n${turn.delivered.join('\n\n')}`,
    );
  }
  if (turn.waiting.length > 0) {
    parts.push(`New messages, sent just now:\n\n${turn.waiting.join('\n\n')}`);
  }
  return withCarriedContext(turn.summary, parts.join('\n\n'));
}

function clip(value: unknown): string {
  const text =
    typeof value === 'string' ? value : (JSON.stringify(value ?? null) ?? '');
  return text.length > MAX_HANDED_OVER_CHARS
    ? `${text.slice(0, MAX_HANDED_OVER_CHARS)}… (cut)`
    : text;
}
