import { describe, expect, it } from 'vitest';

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
      readScriptResult(`2 cards match.\n\n${JSON.stringify(TASKS, null, 2)}`),
    ).toEqual({ value: TASKS, note: '2 cards match.' });
  });

  it('parses the JSON a chat-history read answers after its data line', () => {
    const result = { threads: [{ id: 'r1', title: 'Fix login' }] };

    expect(readScriptResult(historyResultText(result))).toEqual({
      value: result,
      note: expect.any(String),
    });
  });

  it('takes the document from the earliest line it parses from', () => {
    expect(readScriptResult('Note.\n[1,\n[2]]')).toEqual({
      value: [1, [2]],
      note: 'Note.',
    });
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
