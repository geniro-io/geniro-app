import { z } from 'zod';

import {
  AgentAskActionSchema,
  type AnswerMarkOutcome,
  type AnswerMessage,
  AnswerMessageSchema,
  COMPACTION_RECORDS_NOTHING,
  RunOutcomeAcceptanceSchema,
  type RunOutcomeInput,
  type RunOutcomeWriteOutcome,
  THREAD_NEEDS_YOU_MAX,
  THREAD_OUTCOME_SUMMARY_MAX,
  type ThreadOutcomeInput,
  ThreadOutcomeKindSchema,
  type ThreadOutcomeWriteOutcome,
} from '../../../agents/chat.types';
import type { HostSinkUnavailable } from '../../../agents/services/host-sink.broker';
import { hasHiddenText } from '../../../agents/utils/hidden-text';
import { readToolArgs } from '../tool-args';

/** Far past any real pull request URL; refused rather than stored in a ledger that is never pruned. */
const PR_URL_MAX = 2048;
/** A few sentences; refused past it, never cut. */
export const OUTCOME_SUMMARY_MAX = 1000;

export const RecordOutcomeArgsSchema = z
  .object({
    pr_number: z.number().int().min(1),
    pr_url: z
      .string()
      .trim()
      .min(1, 'pr_url is empty')
      .max(PR_URL_MAX, `pr_url is over ${PR_URL_MAX} characters`),
    draft: z.boolean(),
    review_rounds: z.number().int().min(0).optional(),
    acceptance: RunOutcomeAcceptanceSchema,
    summary: z
      .string()
      .trim()
      .max(
        OUTCOME_SUMMARY_MAX,
        `summary is over ${OUTCOME_SUMMARY_MAX} characters`,
      )
      .optional(),
  })
  .strict();

/** The call's arguments, or what is wrong with them. Never throws. */
export function readRecordOutcome(
  args: Record<string, unknown>,
): RunOutcomeInput | { error: string } {
  const read = readToolArgs(RecordOutcomeArgsSchema, args);
  if (!read.ok) {
    return { error: read.error };
  }
  return {
    prNumber: read.query.pr_number,
    prUrl: read.query.pr_url,
    draft: read.query.draft,
    reviewRounds: read.query.review_rounds ?? null,
    acceptance: read.query.acceptance,
    summary: read.query.summary || null,
  };
}

/** The receipt for a record that was not refused. */
export function recordOutcomeResultText(
  outcome:
    | Exclude<RunOutcomeWriteOutcome, { status: 'refused' }>
    | HostSinkUnavailable,
): string {
  if (outcome.status === 'unavailable') {
    return `Not recorded: ${outcome.reason}.`;
  }
  const unmeasured =
    outcome.reviewRounds === null
      ? ' review_rounds is not measured, since none was sent: when you know how many reviews ran after the pull request was built, send record_outcome again with the same fields and review_rounds (integer).'
      : '';
  if (outcome.status === 'unchanged') {
    return `Unchanged: outcome ${outcome.seq} already records this draft state, review rounds and acceptance for the pull request, so nothing was written.${unmeasured}`;
  }
  return `Recorded as outcome ${outcome.seq} (${outcome.questionsAsked} ${outcome.questionsAsked === 1 ? 'question' : 'questions'} asked of the user on this run so far).${unmeasured}`;
}

export const ThreadOutcomeArgsSchema = z
  .object({
    outcome: ThreadOutcomeKindSchema,
    summary: z
      .string()
      .trim()
      .min(
        1,
        'summary is required with outcome: say in a sentence or three what was done and what is left',
      )
      .max(
        THREAD_OUTCOME_SUMMARY_MAX,
        `summary is over ${THREAD_OUTCOME_SUMMARY_MAX} characters`,
      )
      .refine(
        (summary) => !hasHiddenText(summary, true),
        'summary holds a control or format character',
      ),
    needs_you: z
      .string()
      .trim()
      .max(
        THREAD_NEEDS_YOU_MAX,
        `needs_you is over ${THREAD_NEEDS_YOU_MAX} characters: say in one sentence what the user must decide or do`,
      )
      .refine(
        (needsYou) => !hasHiddenText(needsYou, true),
        'needs_you holds a control or format character',
      )
      .optional(),
    action: AgentAskActionSchema.optional().catch(undefined),
    main_page: z.preprocess(
      (page) =>
        typeof page === 'string' && page.trim() === '' ? undefined : page,
      z.string().trim().optional(),
    ),
  })
  .strict();

/**
 * Take `answer`, and the `reply_to` that goes with it, out of a call: they mark
 * a message whatever else the call records, so the two other readers never see
 * them.
 */
export function takeAnswer(args: Record<string, unknown>):
  | {
      answer: AnswerMessage | null;
      replyTo: string | null;
      rest: Record<string, unknown>;
    }
  | { error: string } {
  const { answer, reply_to: named, ...rest } = args;
  const replyTo = typeof named === 'string' ? named.trim() || null : null;
  if (replyTo === null && (named ?? '') !== '') {
    return { error: 'reply_to is the text a message of the user gives for it' };
  }
  if (answer === undefined || answer === null) {
    return replyTo === null
      ? { answer: null, replyTo, rest }
      : { error: 'reply_to goes with answer: send both' };
  }
  const read = AnswerMessageSchema.safeParse(answer);
  return read.success
    ? { answer: read.data, replyTo, rest }
    : {
        error:
          'answer is "final" (the message you end this turn with) or "previous" (the last message you wrote before this call)',
      };
}

export const UNKNOWN_REPLY =
  'nothing was marked: reply_to names no message the user sent this thread from the Manager. Copy it from the note under that message, or leave it out';

/** The receipt for a marked answer that was not refused. */
export function answerMarkResultText(
  message: AnswerMessage,
  replyTo: string | null,
  outcome:
    | Exclude<AnswerMarkOutcome, { status: 'unknown-reply' }>
    | HostSinkUnavailable,
): string {
  if (outcome.status === 'unavailable') {
    return `Answer not marked: ${outcome.reason}.`;
  }
  if (outcome.status === 'compacting') {
    return `Answer not marked: ${COMPACTION_RECORDS_NOTHING}.`;
  }
  if (outcome.status === 'in-call') {
    return "Nothing to mark: you are answering another agent's call, so your reply goes to your caller as its result. End your turn with your full answer.";
  }
  const receipt =
    message === 'final'
      ? 'The message you end this turn with is marked as the answer: write the whole answer in it, and nothing after it.'
      : "Your last message before this call is marked as the answer: the user reads it on the thread's card, so do not repeat it or point back to it.";
  return replyTo === null
    ? receipt
    : `${receipt} The Manager shows it as the answer to the user's message.`;
}

/** Whether a call records how the thread ended rather than a pull request. */
export function isThreadOutcomeCall(args: Record<string, unknown>): boolean {
  return args.outcome !== undefined && args.outcome !== null;
}

const THREAD_OUTCOME_KEYS: ReadonlySet<string> = new Set([
  'outcome',
  'summary',
  'needs_you',
  'action',
  'main_page',
]);

const PULL_REQUEST_FIELDS_HINT = `nothing was recorded, so send the thread outcome again without the pull request fields, then record the pull request in a second call of its own with "pr_number" (integer), "pr_url", "draft" (true or false) and "acceptance" (${RunOutcomeAcceptanceSchema.options.join(', ')}), and "review_rounds" (integer) and "summary" if you have them`;

/** A thread outcome call's arguments, or what is wrong with them. Never throws. */
export function readThreadOutcomeCall(
  args: Record<string, unknown>,
): ThreadOutcomeInput | { error: string } {
  const read = readToolArgs(ThreadOutcomeArgsSchema, args);
  if (!read.ok) {
    const hasOtherKeys = Object.entries(args).some(
      ([key, value]) => value !== null && !THREAD_OUTCOME_KEYS.has(key),
    );
    return {
      error: `${read.error} — a thread outcome takes only "outcome", "summary", "needs_you", "action" and "main_page"${hasOtherKeys ? `; ${PULL_REQUEST_FIELDS_HINT}` : ''}`,
    };
  }
  return {
    kind: read.query.outcome,
    summary: read.query.summary,
    needsYou: read.query.needs_you ?? null,
    ...(read.query.action === undefined ? {} : { action: read.query.action }),
    mainPage: read.query.main_page ?? null,
  };
}

/** The receipt for a thread outcome that was not refused. */
export function threadOutcomeResultText(
  outcome:
    | Exclude<ThreadOutcomeWriteOutcome, { status: 'refused' }>
    | HostSinkUnavailable,
): string {
  if (outcome.status === 'unavailable') {
    return `Not recorded: ${outcome.reason}.`;
  }
  if (outcome.status === 'unchanged') {
    return `Unchanged: outcome ${outcome.seq} already records this, so nothing was written.`;
  }
  return outcome.droppedMainPage === undefined
    ? `Recorded as the thread's outcome ${outcome.seq}.`
    : `Recorded as the thread's outcome ${outcome.seq}, without main_page: "${outcome.droppedMainPage}" names no page this thread published.`;
}
