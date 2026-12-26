import { redactSecrets } from '../../diagnostics/utils/redact';
import type { CardQuestion } from '../adapters/adapter.types';
import type { WireRow } from '../chat.types';
import { asksForSecret } from './card-questions';
import { asArray, asRecord, asString, parseJsonColumn } from './json-util';

const TOTAL_CHARS = 30_000;
const LAST_REPLY_HEAD_CHARS = 2_000;
const LAST_REPLY_TAIL_CHARS = 4_000;
const USER_CHARS = 12_000;
const MESSAGE_CHARS = 1_200;
const QUESTION_CHARS = 600;

export type ExcerptRow = Pick<WireRow, 'seq' | 'memberId' | 'payload'>;

/** A thread's own flow, each list newest first. */
export interface ThreadExcerptRows {
  userMessages: readonly ExcerptRow[];
  agentMessages: readonly ExcerptRow[];
  verdicts: readonly ExcerptRow[];
  /** The `approval_request` rows those verdicts answer. */
  requests: readonly ExcerptRow[];
  outcome: ExcerptRow | null;
}

export interface ThreadExcerpt {
  text: string;
  lastUserMessage: string | null;
}

/** The end of a thread's own conversation; `memberId` is the member of a team that spoke last. */
export interface ThreadStanding {
  afterSeq: number;
  agentSpokeLast: boolean;
  memberId: string | null;
}

/**
 * What a person and their agent said to each other, for a short request to a
 * model: no steps, command output, files or pictures. The newest agent reply is
 * kept first, then what the person wrote and answered, then the older replies
 * while there is room; it reads in the order it was said. Null before the agent
 * has said anything.
 */
export function threadExcerpt(
  rows: ThreadExcerptRows,
  speakerOf: (memberId: string | null) => string,
): ThreadExcerpt | null {
  const [lastReply, ...olderReplies] = rows.agentMessages;
  if (lastReply === undefined) {
    return null;
  }
  const kept: { seq: number; text: string }[] = [];
  let room = TOTAL_CHARS;
  const keep = (seq: number, text: string): boolean => {
    if (text.length + 1 > room) {
      return false;
    }
    room -= text.length + 1;
    kept.push({ seq, text });
    return true;
  };

  keep(
    lastReply.seq,
    `${speakerOf(lastReply.memberId)}: ${headAndTail(saidIn(lastReply))}`,
  );
  const needsYou = clean(asString(fieldsOf(rows.outcome)?.needsYou) ?? '');
  if (rows.outcome !== null && needsYou !== '') {
    keep(rows.outcome.seq, cut(`Left for the user: ${needsYou}`));
  }

  let userRoom = USER_CHARS;
  let since = lastReply.seq;
  for (const row of rows.userMessages) {
    const text = cut(`User: ${saidIn(row)}`);
    userRoom -= text.length + 1;
    if (userRoom < 0 || !keep(row.seq, text)) {
      break;
    }
    since = Math.min(since, row.seq);
  }

  const requests = new Map(
    rows.requests.map((row) => {
      const fields = fieldsOf(row);
      return [asString(fields?.id), fields];
    }),
  );
  for (const row of rows.verdicts) {
    const verdict = fieldsOf(row);
    const text = answeredCard(
      requests.get(asString(verdict?.id)) ?? null,
      asString(verdict?.answer),
    );
    if (row.seq < since || (text !== null && !keep(row.seq, text))) {
      break;
    }
  }

  for (const row of olderReplies) {
    const said = saidIn(row);
    if (
      said !== '' &&
      !keep(row.seq, cut(`${speakerOf(row.memberId)}: ${said}`))
    ) {
      break;
    }
  }

  const lastUserMessage = rows.userMessages[0];
  return {
    text: kept
      .sort((a, b) => a.seq - b.seq)
      .map((entry) => entry.text)
      .join('\n'),
    lastUserMessage:
      lastUserMessage === undefined ? null : saidIn(lastUserMessage),
  };
}

function answeredCard(
  request: Record<string, unknown> | null,
  answer: string | null,
): string | null {
  const questions = asArray(request?.questions) as CardQuestion[];
  if (questions.length === 0 || !answer || asksForSecret(questions)) {
    return null;
  }
  const asked = questions
    .map(({ question, options }) => {
      const labels = asArray(options).map((option) =>
        clean(asString(asRecord(option)?.label) ?? ''),
      );
      const words = clean(asString(question) ?? '');
      return labels.length === 0 ? words : `${words} [${labels.join(' | ')}]`;
    })
    .join('\n');
  return cut(
    `Assistant asked: ${cut(asked, QUESTION_CHARS)}\nUser answered: ${clean(answer)}`,
  );
}

function fieldsOf(row: ExcerptRow | null): Record<string, unknown> | null {
  return row === null ? null : asRecord(parseJsonColumn(row.payload));
}

function saidIn(row: ExcerptRow): string {
  const fields = fieldsOf(row);
  return [
    clean(asString(fields?.text) ?? ''),
    ...asArray(fields?.images).map(() => '[picture]'),
  ]
    .filter((part) => part !== '')
    .join('\n');
}

function clean(text: string): string {
  return redactSecrets(text)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '[picture]')
    .trim();
}

function cut(text: string, max = MESSAGE_CHARS): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

function headAndTail(text: string): string {
  return text.length <= LAST_REPLY_HEAD_CHARS + LAST_REPLY_TAIL_CHARS
    ? text
    : `${text.slice(0, LAST_REPLY_HEAD_CHARS)}\n[…]\n${text.slice(-LAST_REPLY_TAIL_CHARS)}`;
}
