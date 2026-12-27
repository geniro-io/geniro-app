import { describe, expect, it } from 'vitest';

import { readPluginSummary } from './plugin-summary';

const ALL = {
  value: '/rate',
  label: 'in 14 days',
  state: '/health',
  bars: '/days',
  text: '/now',
};

describe('readPluginSummary', () => {
  it('reads the figure, state, bars and text the command printed', () => {
    expect(
      readPluginSummary(ALL, {
        rate: '79%',
        health: 'warning',
        days: [[2, 0], [1, 1], 3],
        now: 'prod #482',
      }),
    ).toEqual({
      label: 'in 14 days',
      value: '79%',
      state: 'warning',
      bars: [
        { good: 2, bad: 0 },
        { good: 1, bad: 1 },
        { good: 3, bad: 0 },
      ],
      text: 'prod #482',
      problem: null,
    });
  });

  it('cuts a value to 12 characters, a text to 80 and the bars to the newest 30', () => {
    const reading = readPluginSummary(ALL, {
      rate: '1234567890123',
      health: 'ok',
      days: Array.from({ length: 40 }, (_, day) => day),
      now: '😀'.repeat(300),
    });

    expect(reading.value).toBe('12345678901…');
    expect([...reading.text!]).toHaveLength(80);
    expect(reading.text!.isWellFormed()).toBe(true);
    expect(reading.bars).toHaveLength(30);
    expect(reading.bars?.at(-1)).toEqual({ good: 39, bad: 0 });
    expect(readPluginSummary(ALL, { rate: '123456789012' }).value).toBe(
      '123456789012',
    );
  });

  it('keeps markup as the text it is and drops line breaks, control, invisible and bidirectional characters', () => {
    expect(
      readPluginSummary(ALL, {
        rate: 0,
        now: '<b>go</b>\n\u202Eevil\u200B\u0007 👩‍🚀',
      }),
    ).toMatchObject({ value: '0', text: '<b>go</b> evil 👩‍🚀' });
  });

  it('answers null for what is not there or not of its kind, naming each pointer', () => {
    const reading = readPluginSummary(ALL, {
      rate: { nested: true },
      health: 'broken',
      days: 'many',
    });

    expect(reading).toMatchObject({
      value: null,
      state: null,
      bars: null,
      text: null,
    });
    for (const pointer of ['/rate', '/health', '/days', '/now']) {
      expect(reading.problem).toContain(pointer);
    }
  });

  it('draws a bar that is no positive number as empty instead of breaking the row', () => {
    expect(
      readPluginSummary(ALL, { days: [-1, 'x', null, [1, 'y'], Infinity] })
        .bars,
    ).toEqual([
      { good: 0, bad: 0 },
      { good: 0, bad: 0 },
      { good: 0, bad: 0 },
      { good: 1, bad: 0 },
      { good: 0, bad: 0 },
    ]);
  });

  it('has no problem to tell before the first run', () => {
    expect(readPluginSummary(ALL, null)).toEqual({
      label: 'in 14 days',
      value: null,
      state: null,
      bars: null,
      text: null,
      problem: null,
    });
  });
});
