import { overLimit } from '../../../utils/over-limit';
import type { CardQuestion } from '../adapters/adapter.types';
import {
  HOST_QUESTION_TOOL,
  type HostQuestion,
  MAX_ANSWER_LENGTH,
  MAX_HOST_QUESTION_OPTIONS,
  MAX_HOST_QUESTIONS,
  MAX_QUESTION_HEADER_LENGTH,
  type RowOrigin,
} from '../chat.types';
import { cardQuestions } from './card-questions';
import { isHostToolCall } from './host-tool';
import { clipCardText } from './resource-card-values';
import { originFields } from './row-origin';

/**
 * The name geniro's own MCP server carries in every run.
 *
 * One name for every run, because Claude sends the tool list ahead of the
 * system prompt: a per-run name changes every tool name and voids the prompt
 * cache between chats. Runs never shared an endpoint through it — each turn's
 * URL (`/v1/mcp/<runId>/<memberId>[/<conversationId>]`) and call token pick the
 * run, and each CLI process, codex thread or ACP session is handed its own copy.
 */
export const HOST_MCP_SERVER_NAME = 'geniro';

/** The per-run name runs used before {@link HOST_MCP_SERVER_NAME}; stored rows still carry it. */
export function legacyHostMcpServerName(runId: string): string {
  return `geniro-${runId.slice(0, 8)}`;
}

/** Every name a stored row of this run may give geniro's own server. */
export function hostMcpServerNamesOf(runId: string): readonly string[] {
  return [HOST_MCP_SERVER_NAME, legacyHostMcpServerName(runId)];
}

/**
 * Whether a server name is geniro's own endpoint, as a CLI reports it back.
 *
 * `system/init`'s `mcp_servers` lists it among the user's servers, and the MCP
 * panel is drawn from that list; the row is not the user's to see or switch
 * off. The legacy shape is matched exactly (eight lowercase hex characters, a
 * UUID's first segment), so a user's `geniro-<word>` server stays listed. A
 * user's own server named exactly `geniro` is hidden with ours.
 */
export function isHostMcpServerName(name: string): boolean {
  return name === HOST_MCP_SERVER_NAME || /^geniro-[0-9a-f]{8}$/.test(name);
}

/**
 * Whether a permission request names geniro's OWN question tool on geniro's
 * own server — the one call the daemon approves for the user.
 *
 * Approving it is not a permission being waived, it is a DOUBLE gate being
 * removed: what the agent is asking to run is the act of asking the user
 * something, and the user's real decision is the question card that follows.
 * Left un-approved, an `ask`-posture chat shows "may I ask you a question?"
 * and then asks the question — a press with nothing behind it.
 *
 * How the SERVER-qualified spellings are matched belongs to
 * {@link isHostToolCall}, which every host tool shares.
 * The bare-name arm below is this tool's alone: it predates that helper and no
 * shipped CLI is known to send it, but the tool has been live on this arm, so
 * removing it would narrow a permission that already works. A newer host tool
 * gets the qualified spellings only.
 */
export function isHostQuestionCall(
  serverName: string | null,
  toolName: string,
): boolean {
  return (
    (serverName !== null && toolName === HOST_QUESTION_TOOL) ||
    isHostToolCall(serverName, toolName, HOST_QUESTION_TOOL)
  );
}

/**
 * Caps on each TEXT field of one `ask_user_question` call, beside the COUNT
 * caps in `chat.types.ts` (`MAX_HOST_QUESTIONS`, `MAX_HOST_QUESTION_OPTIONS`).
 *
 * The counts alone bounded nothing: four questions of eight options could still
 * carry megabytes, and every byte lands three times — on the card, in the
 * transcript row, and (for a deferred card) in `Run.pendingQuestion`, which is
 * read back on every boot. Sized on the render family's own: a label is a pick,
 * so the plan step title's 200; a description is a sentence or two, so the
 * plan step detail's 600; the question itself may carry the context it needs.
 */
export const MAX_HOST_QUESTION_TEXT_LENGTH = 2000;
export const MAX_HOST_OPTION_LABEL_LENGTH = 200;
export const MAX_HOST_OPTION_DESCRIPTION_LENGTH = 600;
export const MAX_HOST_QUESTION_TITLE_LENGTH = 200;
export const MAX_HOST_QUESTION_REPLY_LENGTH = 4000;

/**
 * Read an `ask_user_question` tool call's arguments into questions the card can
 * render.
 *
 * Defensive rather than schema-validating, on the same rule the adapters' own
 * question projections follow: the caller is a model, so a field can be
 * anything at all, and the honest answers are "here is what parsed" and "none
 * of it did" — never a throw across the transport. A question with no options
 * is DROPPED rather than rendered, because the card's whole affordance is
 * picking one, and an option-less question is a card with nothing to press.
 *
 * The COUNT caps truncate rather than refuse: a model that sends nine options
 * has still asked a real question, and failing the call would leave it with no
 * way to ask at all. The TEXT caps refuse before a call reaches this read
 * ({@link hostQuestionTextOverflow}); the slices below are the backstop for a
 * stored question read back at boot. Text is never trimmed — a label is also
 * the ANSWER sent back, and the identity a re-ask is matched on.
 */
export function readHostQuestions(
  args: Record<string, unknown>,
): HostQuestion[] {
  const raw = args.questions;
  if (!Array.isArray(raw)) {
    return [];
  }
  const questions: HostQuestion[] = [];
  for (const entry of raw.slice(0, MAX_HOST_QUESTIONS)) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }
    const q = entry as {
      question?: unknown;
      header?: unknown;
      multiSelect?: unknown;
      options?: unknown;
    };
    if (typeof q.question !== 'string' || q.question.trim().length === 0) {
      continue;
    }
    const options = (Array.isArray(q.options) ? q.options : [])
      .slice(0, MAX_HOST_QUESTION_OPTIONS)
      .flatMap((option): HostQuestion['options'] => {
        // A bare string is accepted beside the documented object: it is what a
        // model reaches for first, and refusing it would drop a whole question
        // over a shape nobody would notice was wrong.
        if (typeof option === 'string') {
          return option.trim().length > 0
            ? [{ label: option.slice(0, MAX_HOST_OPTION_LABEL_LENGTH) }]
            : [];
        }
        if (typeof option !== 'object' || option === null) {
          return [];
        }
        const o = option as { label?: unknown; description?: unknown };
        if (typeof o.label !== 'string' || o.label.trim().length === 0) {
          return [];
        }
        return [
          {
            label: o.label.slice(0, MAX_HOST_OPTION_LABEL_LENGTH),
            ...(typeof o.description === 'string' && o.description.length > 0
              ? {
                  description: o.description.slice(
                    0,
                    MAX_HOST_OPTION_DESCRIPTION_LENGTH,
                  ),
                }
              : {}),
          },
        ];
      });
    if (options.length === 0) {
      continue;
    }
    questions.push({
      question: q.question.slice(0, MAX_HOST_QUESTION_TEXT_LENGTH),
      ...(typeof q.header === 'string' &&
      q.header.length > 0 &&
      q.header.length <= MAX_QUESTION_HEADER_LENGTH
        ? { header: q.header }
        : {}),
      ...(q.multiSelect === true ? { multiSelect: true } : {}),
      options,
    });
  }
  return questions;
}

/**
 * The refusal for the first text over its cap that {@link readHostQuestions}
 * would keep, or null. It reads exactly the fields that read keeps: the first
 * {@link MAX_HOST_QUESTIONS} questions and the first
 * {@link MAX_HOST_QUESTION_OPTIONS} options of each, the title as trimmed.
 */
export function hostQuestionTextOverflow(
  args: Record<string, unknown>,
): string | null {
  const title = typeof args.title === 'string' ? args.title.trim() : undefined;
  const titleOverflow = overflowOf(
    'title',
    title,
    MAX_HOST_QUESTION_TITLE_LENGTH,
  );
  if (titleOverflow !== null) {
    return titleOverflow;
  }
  const replyOverflow = overflowOf(
    'reply',
    hostQuestionReply(args),
    MAX_HOST_QUESTION_REPLY_LENGTH,
  );
  if (replyOverflow !== null) {
    return replyOverflow;
  }
  const raw: unknown[] = Array.isArray(args.questions)
    ? args.questions.slice(0, MAX_HOST_QUESTIONS)
    : [];
  for (const [i, entry] of raw.entries()) {
    if (typeof entry !== 'object' || entry === null) {
      continue;
    }
    const q = entry as { question?: unknown; options?: unknown };
    const questionOverflow = overflowOf(
      `questions[${i}].question`,
      q.question,
      MAX_HOST_QUESTION_TEXT_LENGTH,
    );
    if (questionOverflow !== null) {
      return questionOverflow;
    }
    const options: unknown[] = Array.isArray(q.options)
      ? q.options.slice(0, MAX_HOST_QUESTION_OPTIONS)
      : [];
    for (const [j, option] of options.entries()) {
      const { label, description } = optionFields(option);
      const optionOverflow =
        overflowOf(
          `questions[${i}].options[${j}].label`,
          label,
          MAX_HOST_OPTION_LABEL_LENGTH,
        ) ??
        overflowOf(
          `questions[${i}].options[${j}].description`,
          description,
          MAX_HOST_OPTION_DESCRIPTION_LENGTH,
        );
      if (optionOverflow !== null) {
        return optionOverflow;
      }
    }
  }
  return null;
}

/** What the agent says to a question the user answered this one with, or null. */
export function hostQuestionReply(
  args: Record<string, unknown>,
): string | null {
  return typeof args.reply === 'string' && args.reply.trim() !== ''
    ? args.reply.trim()
    : null;
}

function optionFields(option: unknown): {
  label?: unknown;
  description?: unknown;
} {
  if (typeof option === 'string') {
    return { label: option };
  }
  return typeof option === 'object' && option !== null ? option : {};
}

function overflowOf(
  field: string,
  value: unknown,
  limit: number,
): string | null {
  if (typeof value !== 'string' || value.length <= limit) {
    return null;
  }
  return `${overLimit(field, value.length, limit)}. Nothing was shown to the user. Publish the long text as a page with show_artifact, pass its id in \`artifacts\`, and ask a short question that refers to it.`;
}

/** geniro's own questions as the user's question card. */
export function hostCardQuestions(
  questions: readonly HostQuestion[],
): CardQuestion[] {
  return cardQuestions(
    questions.map((question) => ({
      question: question.question,
      header: question.header ?? null,
      multiSelect: question.multiSelect === true,
      options: question.options.map((option) => ({
        label: option.label,
        description: option.description ?? null,
        preview: null,
      })),
    })),
  );
}

/** A question card's input, spelled the way its row and its registry entry are. */
export function hostQuestionCardInput(
  title: string | null,
  questions: HostQuestion[],
): { title?: string; questions: HostQuestion[] } {
  return { ...(title === null ? {} : { title }), questions };
}

/** The thread's one line for a question asked again, which gets no card. */
export function repeatedQuestionRow(
  questions: readonly HostQuestion[],
  origin: RowOrigin | undefined,
) {
  const first = (questions[0]?.question ?? '').replace(/\s+/g, ' ').trim();
  const more = questions.length - 1;
  return {
    severity: 'info' as const,
    caption: 'Already answered',
    message: `${clipCardText(first)}${more > 0 ? ` (+${more} more)` : ''}`,
    woke: false,
    ...originFields(origin),
  };
}

/**
 * The message a DEFERRED card's verdict is delivered as — the run's next user
 * turn, since the call that asked is long gone.
 *
 * An answer is sent VERBATIM and nothing is wrapped around it: the agent was
 * already told (see `POSTED_QUESTION_RESULT`, beside the `ask_user_question`
 * tool) that the reply arrives as its next message, so a `The user answered: …`
 * prefix would be geniro narrating over the user's own words in their own
 * conversation. The other two
 * arms are NOT the user's words, and are marked as geniro's so the model never
 * quotes them back as something a person said.
 */
export function deferredAnswerMessage(allow: boolean, answer?: string): string {
  const said = (answer ?? '').trim();
  if (!allow) {
    return '(The user dismissed the question without answering. Continue without their answer; if you still need it, ask again with the question tool, never as text in your reply.)';
  }
  if (said.length === 0) {
    return '(The user answered the question without saying anything. Continue.)';
  }
  return said.slice(0, MAX_ANSWER_LENGTH);
}
