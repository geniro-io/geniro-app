import { describe, expect, it } from 'vitest';

import {
  STATUS_SUFFIX_LINE_MAX,
  STATUS_SUFFIX_MAX_LINES,
} from '../command-center.types';
import { composeStatusSuffix, type StatusLine } from './status-suffix';

const NOW = Date.parse('2026-11-17T12:00:00.000Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function line(over: Partial<StatusLine> = {}): StatusLine {
  return {
    handle: 't1',
    column: 'working',
    pullRequest: null,
    lastActivityAt: NOW - 3 * MINUTE,
    awaitingReply: false,
    permission: null,
    ...over,
  };
}

function lastActivityPhrase(ms: number): string {
  return composeStatusSuffix([line({ lastActivityAt: NOW - ms })], NOW)!.split(
    '\n',
  )[1]!;
}

describe('composeStatusSuffix', () => {
  it('says of a permission its computer has not heard the end of that the thread may still go by it', () => {
    const endedAt = new Date(NOW).toISOString();
    const words = (unheard: boolean) =>
      composeStatusSuffix([line({ permission: { endedAt, unheard } })], NOW);
    expect(words(false)).toContain(`the user's permission ended at ${endedAt}`);
    expect(words(true)).toContain('it may still go by it');
  });

  it('composes nothing for an empty roster', () => {
    expect(composeStatusSuffix([], NOW)).toBeNull();
  });

  it('states one thread’s column, pull request, activity and the reply it waits for', () => {
    expect(
      composeStatusSuffix(
        [
          line({
            handle: 't2',
            column: 'waiting',
            pullRequest: 42,
            lastActivityAt: null,
            awaitingReply: true,
          }),
        ],
        NOW,
      ),
    ).toBe(
      '[command center] Thread status now:\n- t2 · waiting on the user · PR #42 · no activity yet · you await its reply',
    );
  });

  it('says how long a server has not answered instead of saying its thread works', () => {
    expect(
      composeStatusSuffix(
        [
          line({ silentSince: NOW - 5 * MINUTE }),
          line({ handle: 't2', column: 'done', silentSince: NOW - MINUTE }),
        ],
        NOW,
      )!.split('\n'),
    ).toEqual([
      '[command center] Thread status now:',
      '- t1 · no answer since 5m ago · last activity 3m ago',
      '- t2 · done · last activity 3m ago',
    ]);
  });

  it('gives the age of the last activity in minutes, then hours, then days', () => {
    expect(lastActivityPhrase(0)).toMatch(/last activity 0m ago$/);
    expect(lastActivityPhrase(59 * MINUTE)).toMatch(/last activity 59m ago$/);
    expect(lastActivityPhrase(2 * HOUR)).toMatch(/last activity 2h ago$/);
    expect(lastActivityPhrase(47 * HOUR)).toMatch(/last activity 47h ago$/);
    expect(lastActivityPhrase(49 * HOUR)).toMatch(/last activity 2d ago$/);
  });

  it('lists at most STATUS_SUFFIX_MAX_LINES threads, then a count of the rest', () => {
    const total = STATUS_SUFFIX_MAX_LINES + 5;
    const lines = Array.from({ length: total }, (_, index) =>
      line({ handle: `t${index + 1}` }),
    );

    const text = composeStatusSuffix(lines, NOW)!.split('\n');

    expect(text).toHaveLength(1 + STATUS_SUFFIX_MAX_LINES + 1);
    expect(text[STATUS_SUFFIX_MAX_LINES]).toMatch(/^- t40 · /);
    expect(text.at(-1)).toBe('- …and 5 more threads');
  });

  it('lists finished threads after every other, keeping each group in roster order', () => {
    const text = composeStatusSuffix(
      [
        line({ handle: 't1', column: 'done' }),
        line({ handle: 't2', column: 'working' }),
        line({ handle: 't3', column: 'done' }),
        line({ handle: 't4', column: 'idle' }),
      ],
      NOW,
    )!.split('\n');

    expect(text.slice(1).map((entry) => entry.split(' · ')[0])).toEqual([
      '- t2',
      '- t4',
      '- t1',
      '- t3',
    ]);
  });

  it('cuts finished threads first when the roster is over STATUS_SUFFIX_MAX_LINES', () => {
    const lines = [
      line({ handle: 'done-1', column: 'done' }),
      ...Array.from({ length: STATUS_SUFFIX_MAX_LINES }, (_, index) =>
        line({ handle: `t${index + 1}` }),
      ),
    ];

    const text = composeStatusSuffix(lines, NOW)!.split('\n');

    expect(text.some((entry) => entry.startsWith('- done-1'))).toBe(false);
    expect(text.at(-1)).toBe('- …and 1 more threads');
  });

  it('caps each line at STATUS_SUFFIX_LINE_MAX characters, ending with an ellipsis', () => {
    const text = composeStatusSuffix(
      [line({ handle: 'x'.repeat(STATUS_SUFFIX_LINE_MAX + 40) })],
      NOW,
    )!.split('\n');

    const content = text[1]!.slice(2);
    expect(content).toHaveLength(STATUS_SUFFIX_LINE_MAX);
    expect(content.endsWith('…')).toBe(true);
  });
});
