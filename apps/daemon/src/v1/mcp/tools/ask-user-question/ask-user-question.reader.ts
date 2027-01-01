import { cappedText } from '../../../../utils/tool-arg-synonyms';
import {
  type HostQuestionOutcome,
  MAX_ANSWER_LENGTH,
} from '../../../agents/chat.types';
import { MAX_HOST_QUESTION_TITLE_LENGTH } from '../../../agents/utils/host-question';
import {
  MAX_QUESTION_ATTACHMENTS,
  type QuestionPage,
  tooManyQuestionPagesText,
} from '../../../agents/utils/question-attachments';
import { UNANSWERED_BY_CALLER } from '../../../teams/utils/callee-text';

export const MAX_QUESTION_ARTIFACT_ID_LENGTH = 200;

/**
 * The page ids passed in `artifacts`, in order with repeats dropped, or what is
 * wrong with them. Over the caps is refused, never cut, as the text caps are.
 */
export function readQuestionArtifacts(
  args: Record<string, unknown>,
): { ok: true; ids: string[] } | { ok: false; error: string } {
  const value = args.artifacts;
  if (value === undefined || value === null) {
    return { ok: true, ids: [] };
  }
  if (!Array.isArray(value)) {
    return {
      ok: false,
      error:
        "'artifacts' must be an array of page ids you published with show_artifact.",
    };
  }
  const ids: string[] = [];
  for (const entry of value) {
    if (typeof entry !== 'string' || entry.trim().length === 0) {
      return {
        ok: false,
        error:
          "each entry of 'artifacts' must be a page id: a non-empty string.",
      };
    }
    if (entry.trim().length > MAX_QUESTION_ARTIFACT_ID_LENGTH) {
      return {
        ok: false,
        error: `a page id in 'artifacts' may be at most ${MAX_QUESTION_ARTIFACT_ID_LENGTH} characters.`,
      };
    }
    if (!ids.includes(entry.trim())) {
      ids.push(entry.trim());
    }
  }
  if (ids.length > MAX_QUESTION_ATTACHMENTS) {
    return { ok: false, error: tooManyQuestionPagesText(ids) };
  }
  return { ok: true, ids };
}

/** Why the call is refused: an id this thread never published, and the ids it did. */
export function unknownQuestionArtifactsText(
  unknown: readonly string[],
  published: readonly string[],
): string {
  const named = unknown.map((id) => `'${id}'`).join(', ');
  const known =
    published.length === 0
      ? 'This thread has published no page yet.'
      : `This thread's pages: ${published.map((id) => `'${id}'`).join(', ')}.`;
  return `'artifacts' names ${named}, which this thread never published with show_artifact. ${known} The question was not asked.`;
}

/** Why the call is refused: its words name pages of this thread that 'artifacts' does not pass. */
export function namedPagesLeftOutText(
  leftOut: readonly QuestionPage[],
  passed: readonly string[],
): string {
  const named = leftOut
    .map((page) => `«${page.title}» ('${page.artifactId}')`)
    .join(', ');
  const ids = [...passed, ...leftOut.map((page) => page.artifactId)];
  const retry =
    ids.length > MAX_QUESTION_ATTACHMENTS
      ? tooManyQuestionPagesText(ids)
      : `Ask again with artifacts: [${ids.map((id) => `'${id}'`).join(', ')}].`;
  return `The question names ${named}, a page this thread published, but 'artifacts' does not pass it, so the card would show no page. ${retry} The question was not asked.`;
}

/**
 * The card's optional heading, read and bounded here with the rest of the
 * call's arguments so the endpoint never passes one through raw. Blank reads
 * as absent, on the chart's and the gallery's rule.
 */
export function readHostQuestionTitle(
  args: Record<string, unknown>,
): string | null {
  return cappedText(args.title, MAX_HOST_QUESTION_TITLE_LENGTH);
}

// TWIN PARSER: `REPEATED_QUESTION` in `apps/ui/src/renderer/chats/script-payload.ts`.
const ALREADY_ANSWERED_RESULT =
  'ALREADY_ANSWERED: this call got no answer and showed no card, because these exact words were answered earlier in this turn. The old answer is quoted below as history. It is not a new permission: if you lost it, go on from it, and do not repeat an action you already took. For a new decision, change the wording to say what changed.';

/** Opens a quoted old answer, so no flag copies the words after it. */
export const QUOTED_ANSWER_OPENING =
  'History only, not an answer to this call.';

/**
 * The old answer of an `already_answered` call, sent as a part of its own so
 * the text an answer arrives in never carries it.
 */
export function earlierAnswerText(earlier: {
  said: string;
  at: string;
}): string {
  return `${QUOTED_ANSWER_OPENING} Given at ${earlier.at}: «${earlier.said.slice(0, MAX_ANSWER_LENGTH)}»`;
}

/**
 * The tool result text for one outcome.
 *
 * Every arm SAYS which it is, because the three are decisions the agent has to
 * act on differently and an answer-shaped string for all of them would have a
 * refusal read as an answer. The answer is bounded on the way out for the
 * reason it is bounded on the way in — it reaches the model as one message.
 */
export function hostQuestionResultText(outcome: HostQuestionOutcome): string {
  if (outcome.status === 'answered') {
    return `The user responded: ${outcome.answer.slice(0, MAX_ANSWER_LENGTH)}`;
  }
  if (outcome.status === 'already_answered') {
    return ALREADY_ANSWERED_RESULT;
  }
  if (outcome.status === 'declined') {
    return 'The user dismissed the question without answering. Continue without their answer; if you still need it, ask again with this tool, never as text in your reply.';
  }
  if (outcome.status === 'posted') {
    return POSTED_QUESTION_RESULT;
  }
  if (outcome.status === 'unanswered') {
    return UNANSWERED_BY_CALLER;
  }
  return `The question could not be put to the user (${outcome.reason}). Go on without the answer, or ask again with this tool once it can be put to them — never as text in your reply, where it waits on nobody.`;
}

/** Follows an answer in the user's own words, as a part of its own so none of it reads as theirs. */
export const ASKED_BACK_NOTE =
  '(Geniro: these are the user’s own words, not one of your options. If they decide it, go on. If they ask you something or want it explained, the question is still open: call this tool again with the questions and options word for word as before, and your whole answer to them in `reply`, not in the question. The card then comes back with your answer and the options, also where they answered from another chat. An explanation in your reply text alone may never reach them.)';

/**
 * What the agent is told when the card is on screen and the answer will arrive
 * LATER, as the run's next message (`HostQuestionOutcome`'s `posted` arm).
 *
 * It has to do the work the blocking call used to do for free, so every clause
 * is answering a way the turn went wrong before it existed. **Stop** — the
 * model's own instinct is to carry on and guess, which makes the question
 * pointless. **Do not ask again** — a re-ask raises nothing new (the standing
 * card is adopted) and only spends a turn; this replaces the retry loop that
 * got reported, where an agent timed out twice and then wrote the options into
 * the chat as lettered choices. **Do not restate** — a reply that lists the card's
 * questions again duplicates the card. **The answer arrives as a message** — without
 * that the model reads its next user turn as a non sequitur rather than as the
 * reply to the card, which is the one thing it needs to know to use it.
 */
export const POSTED_QUESTION_RESULT =
  'The question is now on the user’s screen, waiting for them. STOP HERE and end your turn: do not restate the questions or their options in your reply (the card shows them; one short line that you asked is enough), do not answer it yourself, do not guess, and do not call this tool again for the same question — a repeat call raises no new card. When they answer, their reply arrives as your next user message; continue from there. If that reply asks you something instead of deciding, the question is still open: call this tool again with the questions and options word for word as before, and your whole answer to them in `reply`, not in the question.';
