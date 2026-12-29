import {
  asArray,
  asNumber,
  asRecord,
  asString,
} from '../../../utils/json-util';
import type { AgentEvent } from '../../adapter.types';

type Reasoning = Extract<AgentEvent, { type: 'reasoning' }>;

/**
 * Shows the user the agent's answer to a message they sent into a running turn.
 *
 * What Claude writes before a tool call can come back as a "progress update":
 * a short summary inside a `thinking` block, which reads as reasoning and is
 * folded away. After {@link expect} the first such update, or plain text, is
 * the answer and becomes a `text` event; everything else stays as it was.
 *
 * Under `--thinking-display summarized` nothing marks an update, so it is told
 * by what the API does say (measured on 2.1.354, Opus 5.6 and Sonnet 5.6): it
 * follows the reasoning block of the same API message, or it is the only block
 * of a message whose usage counts `thinking_tokens: 0`. That usage comes after
 * the message's tool calls, so a lone block waits for it, behind their rows.
 */
export class ClaudeMidTurnAnswer {
  private owed = false;
  private messageId: string | null = null;
  private thought = false;
  private held: Reasoning | null = null;

  /** The CLI has taken a message of the user's; the agent owes it an answer. */
  expect(): void {
    this.owed = true;
  }

  observe(obj: unknown, events: AgentEvent[]): AgentEvent[] {
    const root = asRecord(obj);
    if (!this.owed || !root || asString(root.parent_tool_use_id)) {
      return events;
    }
    switch (asString(root.type)) {
      case 'assistant':
        return this.onAssistant(asRecord(root.message), events);
      case 'stream_event': {
        const event = asRecord(root.event);
        return asString(event?.type) === 'message_delta'
          ? [...this.settle(thinkingTokensOf(event)), ...events]
          : events;
      }
      case 'user':
      case 'result':
        return [...this.settle(null), ...events];
      default:
        return events;
    }
  }

  private onAssistant(
    message: Record<string, unknown> | null,
    events: AgentEvent[],
  ): AgentEvent[] {
    const out: AgentEvent[] = [];
    const id = asString(message?.id);
    if (id !== this.messageId) {
      out.push(...this.settle(null));
      this.messageId = id;
      this.thought = false;
    }
    for (const event of events) {
      if (event.type === 'text') {
        out.push(...this.settle(null), event);
        this.owed = false;
      } else if (event.type === 'reasoning' && this.owed) {
        if (this.thought) {
          out.push(...this.settle(null), this.answer(event));
        } else {
          this.held = event;
        }
      } else {
        out.push(event);
      }
    }
    this.thought ||= asArray(message?.content).some(
      (block) => asString(asRecord(block)?.type) === 'thinking',
    );
    return out;
  }

  /** Release the held block: the answer when the API spent no thinking on it. */
  private settle(thinkingTokens: number | null): AgentEvent[] {
    const { held } = this;
    this.held = null;
    if (held === null) {
      return [];
    }
    return [thinkingTokens === 0 ? this.answer(held) : held];
  }

  private answer({ type: _reasoning, ...event }: Reasoning): AgentEvent {
    this.owed = false;
    return { ...event, type: 'text', text: event.text.trim() };
  }
}

function thinkingTokensOf(
  delta: Record<string, unknown> | null,
): number | null {
  const usage = asRecord(delta?.usage);
  return asNumber(asRecord(usage?.output_tokens_details)?.thinking_tokens);
}
