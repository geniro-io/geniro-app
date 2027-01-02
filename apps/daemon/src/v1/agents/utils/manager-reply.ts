import { createHash } from 'node:crypto';

import { asRecord, asString } from './json-util';
import type { SentWords } from './literal-answer';

const KEY_CHARS = 8;

/** The name an agent gives the user's message when it says which one it answers. */
export function managerReplyKey(clientMessageId: string): string {
  return createHash('sha256')
    .update(clientMessageId)
    .digest('hex')
    .slice(0, KEY_CHARS);
}

/** The key of a user row written from the manager's chat or the Inbox; null for any other. */
export function managerReplyKeyOf(payload: unknown): string | null {
  const row = asRecord(payload);
  const id = asString(row?.clientMessageId);
  return row?.fromManager === true && id !== null ? managerReplyKey(id) : null;
}

function replyNote(key: string): string {
  return `(Geniro: the user wrote this from the Manager chat and is not looking at this thread. There they see only the message you name as the answer to this one: mark it with \`record_outcome({answer: "final", reply_to: "${key}"})\`, now or turns later. Name only a message that itself gives what they asked to know, or says that what they asked for is done. An acknowledgement, "passed it on", a progress report or news of other work is not the answer: leave \`reply_to\` out there.)`;
}

/**
 * The user's words as the agent is given them, with how to name the answer to
 * each. A command or a skill is left as it is: its CLI would take the note for
 * an argument.
 */
export function withReplyNotes(
  words: SentWords,
  keys: readonly string[],
): SentWords {
  return keys.length === 0 ||
    words.storedText !== undefined ||
    words.text.trimStart().startsWith('/')
    ? words
    : {
        text: [words.text, ...keys.map(replyNote)]
          .filter((part) => part !== '')
          .join('\n\n'),
        storedText: words.text,
      };
}
