import { describe, expect, it } from 'vitest';

import { hostQuestionResultText } from '../tools/ask-user-question/ask-user-question.reader';
import { historyResultText } from '../tools/history-mcp-tool';
import { readScriptResult } from './script-result';

const TASKS = [
  { key: 'QCM-1', title: 'Write the spec' },
  { key: 'QCM-2', title: 'Ship it' },
];

describe('readScriptResult', () => {
  it('parses an answer that is JSON', () => {
    expect(readScriptResult('{"updated":"t1"}')).toEqual({
      value: { updated: 't1' },
      note: null,
    });
  });

  it('parses the JSON after a note, as the board tools answer, and keeps the note', () => {
    expect(
      readScriptResult(
        `2 cards match.\n\n${JSON.stringify(TASKS, null, 2)}`,
        true,
      ),
    ).toEqual({ value: TASKS, note: '2 cards match.' });
  });

  it('parses the JSON a chat-history read answers after its data line', () => {
    const result = { threads: [{ id: 'r1', title: 'Fix login' }] };

    expect(readScriptResult(historyResultText(result), true)).toEqual({
      value: result,
      note: expect.any(String),
    });
  });

  it('takes the document from the earliest line it parses from', () => {
    expect(readScriptResult('Note.\n[1,\n[2]]', true)).toEqual({
      value: [1, [2]],
      note: 'Note.',
    });
  });

  it('returns a multi-line question answer whole, as text', () => {
    const text = hostQuestionResultText({
      status: 'answered',
      answer: 'Подожди:\n1. Напиши в тикет.\n2. Спроси пример письма.',
    });

    expect(readScriptResult(text)).toEqual({ value: text, note: null });
    expect(text).toBe(
      'The user responded: Подожди:\n1. Напиши в тикет.\n2. Спроси пример письма.',
    );
  });

  it('keeps a question answer whose last line is JSON whole', () => {
    const text = hostQuestionResultText({
      status: 'answered',
      answer: 'Use this config:\n{"retries":3}',
    });

    expect(readScriptResult(text)).toEqual({ value: text, note: null });
  });

  it('returns text that carries no JSON document as text', () => {
    expect(readScriptResult('Card QCM-1 moved to done.')).toEqual({
      value: 'Card QCM-1 moved to done.',
      note: null,
    });
  });

  it('returns text whose JSON is followed by more text as text', () => {
    const text = 'Saved:\n{"id":"m1"}\nRead it with memory_read.';

    expect(readScriptResult(text)).toEqual({ value: text, note: null });
  });
});
