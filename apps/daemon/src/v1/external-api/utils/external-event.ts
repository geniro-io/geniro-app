import type { ItemWire } from '../../agents/chat.types';
import {
  type CardOrigin,
  readCardOrigin,
} from '../../agents/utils/card-origin';
import { asRecord, asString } from '../../agents/utils/json-util';
import { endsOwnTurn } from '../../agents/utils/own-turn-end';
import { redactSecrets } from '../../diagnostics/utils/redact';
import type {
  ExternalEventBody,
  ExternalWaiting,
  NumberedEvent,
} from '../external-api.types';

const APPROVAL_TEXT_MAX_CHARS = 4000;

/** Where a CLI's own command or file request says what it is about, in the order a person reads it. */
const APPROVAL_SUBJECTS = [
  'command',
  'file_path',
  'notebook_path',
  'path',
  'filePath',
  'pattern',
  'reason',
];

/** A transcript row as a program sees it; null for a row that is Geniro's own, a tool's data, or another agent's. */
export function externalEventOf(item: ItemWire): NumberedEvent | null {
  const payload = asRecord(item.payload);
  if (payload === null) {
    return null;
  }
  const body = bodyOf(item, payload);
  return body === null ? null : { seq: item.seq, at: item.createdAt, ...body };
}

function bodyOf(
  item: ItemWire,
  payload: Record<string, unknown>,
): ExternalEventBody | null {
  switch (item.kind) {
    case 'approval_request':
      return waitingOf(readCardOrigin(payload.cardOrigin), {
        id: asString(payload.id) ?? '',
        toolName: asString(payload.toolName) ?? '',
        input: payload.input,
        questions: payload.questions,
      });
    case 'approval_verdict': {
      const id = asString(payload.id);
      return id === null ? null : { event: 'answered', data: { id } };
    }
    default:
      return isOwnFlow(item, payload) ? ownFlowBodyOf(item, payload) : null;
  }
}

/** Not a called agent's row, a sub-agent's, or one written while the conversation is being compacted. */
function isOwnFlow(
  { inCall }: ItemWire,
  { parentToolUseId, compactionTurn }: Record<string, unknown>,
): boolean {
  return (
    (inCall ?? null) === null &&
    typeof parentToolUseId !== 'string' &&
    compactionTurn !== true
  );
}

function ownFlowBodyOf(
  { kind, role }: ItemWire,
  payload: Record<string, unknown>,
): ExternalEventBody | null {
  switch (kind) {
    case 'message': {
      const text = asString(payload.text);
      return text === null || (role !== 'user' && role !== 'assistant')
        ? null
        : { event: 'message', data: { role, text } };
    }
    case 'tool_call': {
      const name = asString(payload.name);
      return name === null ? null : { event: 'tool', data: { name } };
    }
    case 'turn_complete':
      return endsOwnTurn(payload) ? { event: 'done', data: {} } : null;
    case 'turn_cancelled':
      return payload.continues === true ? null : { event: 'stopped', data: {} };
    case 'error':
      return payload.insideTurn === true || payload.continues === true
        ? null
        : {
            event: 'error',
            data: {
              message: redactSecrets(
                asString(payload.message) ?? 'The agent failed',
              ),
            },
          };
    default:
      return null;
  }
}

/** A card as a program sees it. One it may not answer says only that a person is waited for in Geniro. */
export function waitingOf(
  origin: CardOrigin,
  card: { id: string; toolName: string; input: unknown; questions?: unknown },
): ExternalWaiting {
  if (origin === 'question') {
    return { event: 'question', data: { id: card.id, ...questionOf(card) } };
  }
  if (origin === 'cli_tool') {
    return {
      event: 'approval',
      data: {
        id: card.id,
        tool: card.toolName,
        text: approvalText(card.input),
      },
    };
  }
  return {
    event: 'waiting_in_geniro',
    data: { title: 'The agent waits for an answer in Geniro' },
  };
}

function questionOf({
  input,
  questions,
}: {
  input: unknown;
  questions?: unknown;
}): {
  text: string;
  options?: string[];
} {
  const asked =
    questionsIn(questions) ?? questionsIn(asRecord(input)?.questions);
  if (asked === null) {
    const record = asRecord(input);
    return {
      text:
        asString(record?.question) ??
        asString(record?.title) ??
        'The agent asks a question',
    };
  }
  const [only] = asked;
  if (asked.length === 1 && only !== undefined) {
    return {
      text: only.text,
      ...(only.options.length === 0 ? {} : { options: only.options }),
    };
  }
  return {
    text: asked
      .map(({ text, options }) =>
        options.length === 0 ? text : `${text} (${options.join(' / ')})`,
      )
      .join('\n'),
  };
}

function questionsIn(
  value: unknown,
): { text: string; options: string[] }[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  const asked = value.flatMap((entry) => {
    const record = asRecord(entry);
    const text = asString(record?.question);
    return record === null || text === null
      ? []
      : [
          {
            text,
            options: (Array.isArray(record.options)
              ? record.options
              : []
            ).flatMap((option) => {
              const label =
                asString(option) ?? asString(asRecord(option)?.label);
              return label === null ? [] : [label];
            }),
          },
        ];
  });
  return asked.length === 0 ? null : asked;
}

function approvalText(input: unknown): string {
  const record = asRecord(input);
  for (const key of APPROVAL_SUBJECTS) {
    const value = record?.[key];
    const text = Array.isArray(value)
      ? value.filter((part) => typeof part === 'string').join(' ')
      : asString(value);
    if (text) {
      return redactSecrets(text).slice(0, APPROVAL_TEXT_MAX_CHARS);
    }
  }
  return '';
}
