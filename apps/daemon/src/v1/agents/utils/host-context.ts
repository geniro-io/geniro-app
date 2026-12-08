import type { AgentEvent, AgentTurnInput } from '../adapters/adapter.types';
import { isSlashCommand } from './session-replacement-notes';

/**
 * The element the turn's instructions are wrapped in, and the sentence inside
 * it saying what they are.
 *
 * ACP has no system-prompt field, so these instructions arrive as part of the
 * USER's turn — and an agent answers what the user says. REPORTED, and then
 * reproduced end to end: a chat opened with `Hello!` got back a paragraph
 * beginning "Got it — I'll treat this as a **rich markdown chat transcript**,
 * not terminal output", listing the formats geniro had just described. The
 * conversation was then genuinely ABOUT geniro's preamble — its own title,
 * however derived, said so — because the preamble was the only substantial
 * thing in the turn. claude never had this: `--append-system-prompt` is out of
 * band, so there is nothing there for the model to reply to.
 *
 * A named element with a stated role is what puts it back out of band as far
 * as anything here can. Both halves matter: the tag is a boundary a model
 * recognises as structure rather than speech, and the sentence is what says
 * which kind of structure, since an unexplained tag is just more text.
 */
export const HOST_CONTEXT_TAG = 'host-context';
export const HOST_CONTEXT_NOTE =
  'The block below is not a message from the user and not a request. It describes the app you are running inside. Follow it, and do not reply to it, summarise it, or mention it.';

const HOST_CONTEXT_OPEN = `<${HOST_CONTEXT_TAG}>\n\n${HOST_CONTEXT_NOTE}\n\n`;
const HOST_CONTEXT_CLOSE = `\n\n</${HOST_CONTEXT_TAG}>`;

/**
 * The user's words followed by the instruction block, wrapped — the one
 * spelling of a prompt that carries instructions.
 *
 * {@link readHostContext} is its inverse, and the two share their delimiters
 * so a change to the wrapping cannot leave the reader looking for the old one.
 */
export function wrapHostContext(prompt: string, instructions: string): string {
  const block = `${HOST_CONTEXT_OPEN}${instructions}${HOST_CONTEXT_CLOSE}`;
  return prompt.length > 0 ? `${prompt}\n\n${block}` : block;
}

/**
 * The instruction block the LAST wrapped block in `text` carried, or null when
 * the text holds none.
 *
 * Read off a `session/load` replay, where the agent hands back each prior user
 * message whole (cursor-agent 2026.09.10-fd3934a: `replayAgentTurn` sends
 * `userMessage.text` as ONE `user_message_chunk`), so this is how a resumed
 * session learns which instructions its conversation already holds without
 * geniro storing a copy. A text the agent altered on the way back simply
 * yields null — the caller then re-sends, which costs one block and never a
 * lost instruction.
 */
export function readHostContext(text: string): string | null {
  const start = text.lastIndexOf(HOST_CONTEXT_OPEN);
  if (start < 0) {
    return null;
  }
  const from = start + HOST_CONTEXT_OPEN.length;
  const end = text.indexOf(HOST_CONTEXT_CLOSE, from);
  return end < 0 ? null : text.slice(from, end);
}

/**
 * Which instruction text a session's conversation holds in a `<host-context>`
 * block, for a CLI that carries part of a turn's instructions in the
 * conversation rather than in its system prompt.
 *
 * The block rides the first turn that can carry it and is sent again only when
 * its text changes or the conversation was compacted, since a compaction
 * summarises the message that held it. One per session: a kept process serves
 * every later turn through the same tracker.
 */
export class SessionContextDelivery {
  constructor(
    private held: string | null,
    private readonly compose: (input: AgentTurnInput) => string,
  ) {}

  /**
   * The turn's prompt and the block it still owes, apart: the adapter sends the
   * block beside the user's words, never inside them, so a CLI's prompt hooks
   * read the user's words alone.
   */
  opening(input: AgentTurnInput): { prompt: string; context: string | null } {
    if (!carriesSessionContext(input)) {
      return { prompt: input.prompt, context: null };
    }
    const context = this.compose(input).trim();
    if (context === '' || context === this.held) {
      return { prompt: input.prompt, context: null };
    }
    return { prompt: input.prompt, context };
  }

  /** The block reached the CLI with a turn's prompt. */
  delivered(context: string): void {
    this.held = context;
  }

  observe(event: AgentEvent): void {
    if (
      event.type === 'context_compacted' &&
      event.phase === 'finished' &&
      event.parentToolUseId === undefined
    ) {
      this.held = null;
    }
  }
}

/**
 * Whether a turn's prompt can take the block: a slash command would read it as
 * its argument, and a probe, a cache warm-up or a resume with no prompt has no
 * reader for it — the block waits for the next turn that has one.
 */
function carriesSessionContext(input: AgentTurnInput): boolean {
  return (
    input.internalProbe !== true &&
    input.commandListProbe !== true &&
    input.resumeOnly !== true &&
    input.promptCacheWarmup !== true &&
    input.prompt.trim() !== '' &&
    !isSlashCommand(input.prompt)
  );
}
