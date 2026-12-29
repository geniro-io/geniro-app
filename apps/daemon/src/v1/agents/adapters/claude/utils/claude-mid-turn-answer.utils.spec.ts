import { describe, expect, it } from 'vitest';

import type { AgentEvent } from '../../adapter.types';
import { mapClaudeMessage } from './claude-message.utils';
import { ClaudeMidTurnAnswer } from './claude-mid-turn-answer.utils';
import { ClaudeSessionCostLedger } from './claude-usage.utils';

type Block =
  | { type: 'thinking'; thinking: string }
  | { type: 'text'; text: string }
  | { type: 'tool_use'; id: string; name: string; input: unknown };

const think = (thinking: string): Block => ({ type: 'thinking', thinking });
const say = (text: string): Block => ({ type: 'text', text });
const call = (id: string): Block => ({
  type: 'tool_use',
  id,
  name: 'Bash',
  input: { command: 'ls' },
});

/** One API message as the CLI prints it: a line per block, then its usage. */
function message(
  id: string,
  blocks: Block[],
  thinkingTokens: number | null,
  parent: string | null = null,
): unknown[] {
  return [
    ...blocks.map((block) => ({
      type: 'assistant',
      parent_tool_use_id: parent,
      message: { id, role: 'assistant', content: [block] },
    })),
    ...(thinkingTokens === null
      ? []
      : [
          {
            type: 'stream_event',
            parent_tool_use_id: parent,
            event: {
              type: 'message_delta',
              usage: {
                output_tokens_details: { thinking_tokens: thinkingTokens },
              },
            },
          },
        ]),
  ];
}

const toolResult = (id: string): unknown => ({
  type: 'user',
  message: {
    role: 'user',
    content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }],
  },
});

/** What the transcript would hold: the kind of each row and its words. */
function rows(answer: ClaudeMidTurnAnswer, lines: unknown[]): string[] {
  const ledger = new ClaudeSessionCostLedger();
  return lines
    .flatMap((line) => answer.observe(line, mapClaudeMessage(line, ledger)))
    .flatMap((event: AgentEvent) => {
      switch (event.type) {
        case 'text':
          return [`message: ${event.text}`];
        case 'reasoning':
          return [`thought: ${event.text}`];
        case 'tool_call':
          return ['tool'];
        default:
          return [];
      }
    });
}

describe('ClaudeMidTurnAnswer', () => {
  it('makes a message of the summary that follows the reasoning of the same API message', () => {
    const answer = new ClaudeMidTurnAnswer();
    answer.expect();
    expect(
      rows(
        answer,
        message(
          'm1',
          [think('Weighing it.'), think('It is done.'), call('t1')],
          40,
        ),
      ),
    ).toEqual(['thought: Weighing it.', 'message: It is done.', 'tool']);
  });

  it('makes a message of a lone summary the API spent no thinking on', () => {
    const answer = new ClaudeMidTurnAnswer();
    answer.expect();
    expect(
      rows(answer, message('m1', [think('Canberra.'), call('t1')], 0)),
    ).toEqual(['tool', 'message: Canberra.']);
  });

  it('makes a message of the summary when the CLI withholds the reasoning before it', () => {
    const answer = new ClaudeMidTurnAnswer();
    answer.expect();
    expect(
      rows(
        answer,
        message('m1', [think(''), think('It is done.'), call('t1')], 40),
      ),
    ).toEqual(['message: It is done.', 'tool']);
  });

  it('leaves a lone block of real reasoning a thought and waits for the answer', () => {
    const answer = new ClaudeMidTurnAnswer();
    answer.expect();
    expect(
      rows(answer, [
        ...message('m1', [think('Let me look first.'), call('t1')], 25),
        toolResult('t1'),
        ...message(
          'm2',
          [think('Now I know.'), think('Yes, it is.'), call('t2')],
          9,
        ),
      ]),
    ).toEqual([
      'tool',
      'thought: Let me look first.',
      'thought: Now I know.',
      'message: Yes, it is.',
      'tool',
    ]);
  });

  it('counts an answer that came as text, and folds what follows as before', () => {
    const answer = new ClaudeMidTurnAnswer();
    answer.expect();
    expect(
      rows(answer, [
        ...message('m1', [think('Short one.'), say('On it.'), call('t1')], 12),
        toolResult('t1'),
        ...message(
          'm2',
          [think('Next.'), think('Reading the file.'), call('t2')],
          8,
        ),
      ]),
    ).toEqual([
      'thought: Short one.',
      'message: On it.',
      'tool',
      'thought: Next.',
      'thought: Reading the file.',
      'tool',
    ]);
  });

  it('changes nothing in a turn no message of the user joined', () => {
    const answer = new ClaudeMidTurnAnswer();
    expect(
      rows(answer, [
        ...message(
          'm1',
          [think('Plan.'), think('Reading the file.'), call('t1')],
          8,
        ),
        toolResult('t1'),
        ...message('m2', [think('Reading on.'), call('t2')], 0),
      ]),
    ).toEqual([
      'thought: Plan.',
      'thought: Reading the file.',
      'tool',
      'thought: Reading on.',
      'tool',
    ]);
  });

  it('gives each of two messages an answer, in order', () => {
    const answer = new ClaudeMidTurnAnswer();
    answer.expect();
    const first = rows(answer, message('m1', [think('One.'), call('t1')], 0));
    answer.expect();
    const second = rows(answer, message('m2', [think('Two.'), call('t2')], 0));
    expect([...first, ...second]).toEqual([
      'tool',
      'message: One.',
      'tool',
      'message: Two.',
    ]);
  });

  it("never takes a sub-agent's words for the answer", () => {
    const answer = new ClaudeMidTurnAnswer();
    answer.expect();
    expect(
      rows(answer, [
        ...message('d1', [think('a'), think('b'), call('t9')], 3, 'parent'),
        ...message('m1', [think('Mine.'), call('t1')], 0),
      ]),
    ).toEqual(['thought: a', 'thought: b', 'tool', 'tool', 'message: Mine.']);
  });

  it('keeps a held block as a thought when the API message never said what it spent', () => {
    const answer = new ClaudeMidTurnAnswer();
    answer.expect();
    expect(
      rows(answer, [
        ...message('m1', [think('Unsettled.'), call('t1')], null),
        toolResult('t1'),
      ]),
    ).toEqual(['tool', 'thought: Unsettled.']);
  });
});
