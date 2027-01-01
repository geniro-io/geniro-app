import {
  type TellThreadsAnswer,
  type TellThreadsInput,
  TellThreadsSchema,
} from '../../../agents/chat.types';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

/** A `tell_threads` call's arguments, or why they cannot be read. */
export function readTellThreadsArgs(
  args: Record<string, unknown>,
): ToolArgs<TellThreadsInput> {
  return readToolArgs(TellThreadsSchema.strict(), args);
}

/** The answer as the manager reads it: the JSON, then what to do next. */
export function tellThreadsResultText(answer: TellThreadsAnswer): string {
  return `${JSON.stringify(answer)}\n${nextStepOf(answer)}`;
}

function nextStepOf(answer: TellThreadsAnswer): string {
  if (answer.unresolved.length > 0) {
    return 'Nothing was sent. Ask the user which threads they meant — the candidates are listed — then call again.';
  }
  if (answer.permission?.status === 'refused') {
    return `Nothing was sent and nothing was allowed (${answer.permission.code}). ${answer.permission.reason}`;
  }
  const refused = answer.sent.filter((row) => row.outcome === 'refused');
  const waiting = answer.sent.filter((row) => row.outcome === 'waiting');
  const unknown = answer.sent.filter((row) => row.outcome === 'unknown');
  const lines: string[] = [];
  if (refused.length > 0) {
    lines.push(
      `Not delivered to ${refused.map((row) => `${row.to} (${row.code ?? 'refused'})`).join(', ')}: those threads did not get the message, and their watch is unchanged. Tell the user, or try again once the cause is fixed.`,
    );
  }
  if (unknown.length > 0) {
    lines.push(
      `No word from ${unknown.map((row) => row.to).join(', ')}: the computer that thread runs on went silent before it said whether the message arrived, so the thread may have it. Tell the user so.${answer.permission?.status === 'given' ? ` So what the user allowed now is not confirmed, and it ends nothing they allowed before: such a thread may still work by the earlier permission. Both stay above the message box, this one (until ${answer.permission.until}) as not confirmed, until Geniro hears from that computer which of them stands. Tell the user that, and never that the earlier one is over or replaced. If their new words take something back, offer to end it all (\`permission\` with \`end\`): the thread hears that as soon as its computer answers.` : ''}`,
    );
  }
  if (waiting.length > 0) {
    lines.push(
      `Waiting at ${waiting.map((row) => `${row.to} (${row.code ?? 'waiting'})`).join(', ')}: it is read with that thread's next turn, not now.`,
    );
  }
  const delivered = answer.sent
    .filter((row) => row.outcome !== 'refused' && row.outcome !== 'unknown')
    .map((row) => row.to)
    .join(', ');
  if (answer.permission?.status === 'given' && delivered !== '') {
    lines.push(
      `${delivered} may go on without the user until ${answer.permission.until}: each got the user's whole message and decides what it covers; what it does not cover still comes to the user as a question. A question one of them stood on went back to it: do not answer it, and do not ask the user about it. Tell the user only whom it went to and until when: not what a thread will do with it, which you do not know, and no request to confirm or object. The user sees and ends it above the message box.`,
    );
    if (answer.permission.leftOut > 0) {
      lines.push(
        'Their message and what they wrote just before it were together too long, so each thread got the newest whole and a note that earlier words are missing. If those earlier words limit what they allow, send these threads that limit now.',
      );
    }
  } else if (answer.permission?.status === 'ended') {
    const { waiting: untold } = answer.permission;
    if (untold.length > 0) {
      lines.push(
        `Not over yet for ${untold.join(', ')}: the computer that thread runs on did not take the word, so its agents may still go by the permission, and merge. It stays above the message box as not ended, with what it waits for, until that computer hears or its time runs out. Tell the user so, and never that it is over there.`,
      );
    }
    lines.push(
      `What the user had allowed ${untold.length === 0 ? 'these threads' : 'the others, if any,'} is over. They and the agents at work in them are told so. Work under way at this moment may still land: do not tell the user that nothing will be merged after it.`,
    );
  }
  const reached = answer.sent
    .filter((row) => row.outcome !== 'refused')
    .map((row) => row.to)
    .join(', ');
  if (answer.watch === true) {
    lines.push(
      `Watching ${reached}: the next finish of each wakes you once, and that wake ends its watch.`,
    );
  } else if (answer.watch === false) {
    lines.push(
      `No longer watching ${reached}: a finish only puts a Done card in your chat.`,
    );
  }
  lines.push(
    refused.length + waiting.length + unknown.length === 0
      ? 'Each thread above got the message. A reply reaches you as a message of your own; do not poll for it.'
      : 'A reply from a thread that got the message reaches you as a message of your own; do not poll for it.',
  );
  return lines.join('\n');
}
