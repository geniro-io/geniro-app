import { describe, expect, it } from 'vitest';

import type { ToolSpan } from '../chat.types';
import {
  inputKeysOf,
  RETRY_KEY_CHARS,
  RETRY_KEYS_LISTED,
  retryFinder,
  retryKeyChange,
  type TurnEnding,
} from './failure-retry';

function span(patch: Partial<ToolSpan>): ToolSpan {
  return {
    seq: 1,
    resultSeq: 2,
    memberId: 'builder',
    inCall: 'call-1',
    name: 'Edit',
    startMs: 0,
    durationMs: 1,
    open: false,
    delegate: false,
    failed: true,
    ...patch,
  };
}

function retrySpanOf(
  failed: ToolSpan,
  spans: readonly ToolSpan[],
  endings: readonly TurnEnding[],
): ToolSpan | null {
  return retryFinder(spans, endings)(failed);
}

describe('retryFinder', () => {
  const failed = span({ seq: 10 });

  it('takes the first later call of the tool by the member in the same call', () => {
    const spans = [
      failed,
      span({ seq: 14, failed: false }),
      span({ seq: 12, failed: false }),
    ];

    expect(retrySpanOf(failed, spans, [])?.seq).toBe(12);
  });

  it('passes over another tool, another member, another call and a sub-agent', () => {
    const spans = [
      failed,
      span({ seq: 11, name: 'Write' }),
      span({ seq: 12, memberId: 'reviewer' }),
      span({ seq: 13, inCall: 'call-2' }),
      span({ seq: 14, delegate: true }),
    ];

    expect(retrySpanOf(failed, spans, [])).toBeNull();
  });

  it("stops at the end of the conversation's turn, and not at another conversation's", () => {
    const spans = [failed, span({ seq: 20 })];

    expect(
      retrySpanOf(failed, spans, [
        { seq: 15, memberId: 'builder', inCall: 'call-1' },
      ]),
    ).toBeNull();
    expect(
      retrySpanOf(failed, spans, [
        { seq: 15, memberId: 'builder', inCall: 'call-2' },
        { seq: 16, memberId: 'reviewer', inCall: 'call-1' },
      ])?.seq,
    ).toBe(20);
  });

  it("reads a chat's unstamped flow and its own flow as one", () => {
    const own = span({ seq: 10, memberId: null, inCall: null });

    expect(
      retrySpanOf(own, [own, span({ seq: 12, memberId: null, inCall: '' })], [])
        ?.seq,
    ).toBe(12);
  });

  it('reads each call a few times however many of them failed', () => {
    let reads = 0;
    const calls = 2_000;
    const spans = Array.from({ length: calls }, (_, at) => {
      const own = span({ inCall: null, name: `Tool${at % 5}` });
      Object.defineProperty(own, 'seq', {
        get: () => {
          reads += 1;
          return at;
        },
      });
      return own;
    });

    const retryOf = retryFinder(spans, []);
    const retried = spans.filter((failed) => retryOf(failed) !== null);

    expect(retried).toHaveLength(calls - 5);
    expect(reads).toBeLessThan(calls * 50);
  });
});

describe('inputKeysOf', () => {
  it("reads the input's top-level keys from a stored row, an object or a JSON string input", () => {
    expect(
      inputKeysOf(
        JSON.stringify({ name: 'Edit', input: { a: 1, pr: { b: 2 } } }),
      ),
    ).toEqual(['a', 'pr']);
    expect(inputKeysOf({ input: JSON.stringify({ summary: 'x' }) })).toEqual([
      'summary',
    ]);
  });

  it('reads none from an input that is not an object, or a payload that is not JSON', () => {
    expect(inputKeysOf(JSON.stringify({ input: 'ls -la' }))).toEqual([]);
    expect(inputKeysOf(JSON.stringify({ input: [1, 2] }))).toEqual([]);
    expect(inputKeysOf('{not json')).toEqual([]);
  });
});

describe('retryKeyChange', () => {
  it('names the keys left out and the keys sent anew', () => {
    expect(retryKeyChange(['a', 'pr'], ['a', 'summary'])).toEqual({
      dropped: ['pr'],
      added: ['summary'],
    });
  });

  it('lists at most 20 names, each cut to 60 characters', () => {
    const many = Array.from(
      { length: 30 },
      (_, at) => `${'k'.repeat(70)}${at}`,
    );

    const change = retryKeyChange(many, []);

    expect(change.dropped).toHaveLength(RETRY_KEYS_LISTED);
    expect(change.dropped.every((key) => key.length === RETRY_KEY_CHARS)).toBe(
      true,
    );
    expect(change.added).toEqual([]);
  });
});
