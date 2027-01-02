import { asArray, asRecord, asString } from '../../../utils/json-util';
import type { AgentEvent } from '../../adapter.types';
import {
  CLAUDE_QUESTION_TOOL_NAME,
  CLAUDE_SUMMARIZED_LEAD_IN_MAX_CHARS,
  CLAUDE_SUMMARIZED_LEAD_IN_NOTICE,
} from '../claude.const';

/**
 * Where {@link withAnswerNote} leaves a note for {@link ClaudeQuestionLeadIn.withNotice},
 * which takes it off again: only the turn knows where its model reads one.
 */
const ANSWER_NOTE_KEY = '__geniroAnswerNote';

export function withAnswerNote(
  input: unknown,
  note: string | undefined,
): unknown {
  return note === undefined
    ? input
    : { ...asRecord(input), [ANSWER_NOTE_KEY]: note };
}

function takeAnswerNote(input: unknown): {
  note: string | null;
  input: unknown;
} {
  const note = asString(asRecord(input)?.[ANSWER_NOTE_KEY]);
  if (note === null) {
    return { note, input };
  }
  const { [ANSWER_NOTE_KEY]: _taken, ...rest } = asRecord(input)!;
  return { note, input: rest };
}

/** Kept per turn: which question cards were preceded by a summarized lead-in. */
export class ClaudeQuestionLeadIn {
  private collected: string[] = [];
  private pendingQuestion: string | null = null;
  private readonly byRequest = new Map<string, string>();

  constructor(private readonly codeMode = false) {}

  observe(obj: unknown, events: AgentEvent[]): AgentEvent[] {
    if (asString(asRecord(obj)?.parent_tool_use_id)) {
      return events;
    }
    for (const event of events) {
      if (event.parentToolUseId !== undefined) {
        continue;
      }
      switch (event.type) {
        case 'reasoning': {
          const text = event.text.trim();
          if (text) {
            this.collected.push(text);
          }
          break;
        }
        case 'text':
          this.collected = [];
          break;
        case 'tool_call':
          this.pendingQuestion =
            event.name === CLAUDE_QUESTION_TOOL_NAME
              ? this.takeCollected()
              : null;
          this.collected = [];
          break;
        case 'approval_request':
          if (event.toolName === CLAUDE_QUESTION_TOOL_NAME) {
            const summary = this.pendingQuestion ?? this.takeCollected();
            if (summary !== null) {
              this.byRequest.set(event.id, summary);
            }
            this.pendingQuestion = null;
            this.collected = [];
          }
          break;
        default:
          break;
      }
    }
    return events;
  }

  withNotice(id: string, allow: boolean, updatedInput: unknown): unknown {
    const summary = this.byRequest.get(id);
    this.byRequest.delete(id);
    const { note, input } = takeAnswerNote(updatedInput);
    const notice = [note, summary === undefined ? null : leadInNotice(summary)]
      .filter((part) => part !== null)
      .join('\n\n');
    if (!allow || notice === '') {
      return input;
    }
    return this.codeMode
      ? noteOnFirstQuestion(input, notice)
      : appendToAnswer(input, notice);
  }

  private takeCollected(): string | null {
    return this.collected.length > 0 ? this.collected.join('\n\n') : null;
  }
}

function leadInNotice(summary: string): string {
  const quoted =
    summary.length > CLAUDE_SUMMARIZED_LEAD_IN_MAX_CHARS
      ? `${summary.slice(0, CLAUDE_SUMMARIZED_LEAD_IN_MAX_CHARS - 1).trimEnd()}…`
      : summary;
  return CLAUDE_SUMMARIZED_LEAD_IN_NOTICE.replace('%summary', () => quoted);
}

function appendToAnswer(input: unknown, notice: string): unknown {
  const root = asRecord(input);
  if (!root || typeof root.response !== 'string') {
    return input;
  }
  return { ...root, response: `${root.response}\n\n${notice}` };
}

function noteOnFirstQuestion(input: unknown, notice: string): unknown {
  const root = asRecord(input);
  const question = asString(asRecord(asArray(root?.questions)[0])?.question);
  if (!root || typeof root.response !== 'string' || !question) {
    return input;
  }
  const annotations = asRecord(root.annotations) ?? {};
  return {
    ...root,
    annotations: {
      ...annotations,
      [question]: { ...asRecord(annotations[question]), notes: notice },
    },
  };
}
