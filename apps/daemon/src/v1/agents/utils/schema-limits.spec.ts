import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { issueProblems, limitMessage, listProblems } from './schema-limits';

const SCHEMA = z.object({
  rows: z.array(z.string()).min(1).max(3),
  note: z.string().min(2).max(5),
  score: z.number().int().min(1).max(5),
  exactly: z.array(z.string()).length(2),
  fixed: z.string().length(3),
  open: z.number().gt(0).lt(10),
  custom: z
    .number()
    .int({ error: 'custom whole' })
    .max(5, { error: 'custom max' }),
});

const VALID = {
  rows: ['a'],
  note: 'abc',
  score: 3,
  exactly: ['a', 'b'],
  fixed: 'abc',
  open: 5,
  custom: 3,
};

function problemsOf(over: Record<string, unknown>): string[] {
  const parsed = SCHEMA.safeParse(
    { ...VALID, ...over },
    { error: limitMessage },
  );
  return parsed.success ? [] : issueProblems(parsed.error);
}

describe('limitMessage', () => {
  it('words a list over its limit with how many it holds and by how much', () => {
    expect(problemsOf({ rows: ['a', 'b', 'c', 'd', 'e'] })).toEqual([
      'rows: 5 entries, 2 over the 3 limit',
    ]);
  });

  it('words an empty list and a single entry in the singular and plural', () => {
    expect(problemsOf({ rows: [] })).toEqual([
      'rows: 0 entries, at least 1 required',
    ]);
    expect(problemsOf({ exactly: ['a'] })).toEqual([
      'exactly: 1 entry, exactly 2 required',
    ]);
  });

  it('words a text by its characters, over and under', () => {
    expect(problemsOf({ note: 'abcdefgh' })).toEqual([
      'note: 8 characters, 3 over the 5 limit',
    ]);
    expect(problemsOf({ note: 'a' })).toEqual([
      'note: 1 character, at least 2 required',
    ]);
    expect(problemsOf({ fixed: 'abcd' })).toEqual([
      'fixed: 4 characters, exactly 3 required',
    ]);
  });

  it('words a number against its bounds, and a fraction where a whole number is wanted', () => {
    expect(problemsOf({ score: 80 })).toEqual([
      'score: 80 is over the 5 limit',
    ]);
    expect(problemsOf({ score: 0 })).toEqual([
      'score: 0 is under the 1 minimum',
    ]);
    expect(problemsOf({ score: 2.5 })).toEqual([
      'score: 2.5 is not a whole number',
    ]);
    expect(problemsOf({ open: 10 })).toEqual(['open: 10 must be under 10']);
    expect(problemsOf({ open: 0 })).toEqual(['open: 0 must be over 0']);
  });

  it('takes the limit of the field it is about, whatever another field says', () => {
    const tight = z.object({ rows: z.array(z.string()).max(4) });
    const loose = z.object({ rows: z.array(z.string()).max(6) });
    const seven = { rows: Array.from({ length: 7 }, () => 'x') };

    const word = (schema: z.ZodType) => {
      const parsed = schema.safeParse(seven, { error: limitMessage });
      return parsed.success ? [] : issueProblems(parsed.error);
    };

    expect(word(tight)).toEqual(['rows: 7 entries, 3 over the 4 limit']);
    expect(word(loose)).toEqual(['rows: 7 entries, 1 over the 6 limit']);
  });

  it('leaves a message the schema wrote as it wrote it, and a rule it does not word', () => {
    expect(problemsOf({ custom: 2.5 })).toEqual(['custom: custom whole']);
    expect(problemsOf({ custom: 9 })).toEqual(['custom: custom max']);
    expect(problemsOf({ score: 'x' })).toEqual([
      'score: Invalid input: expected number, received string',
    ]);
  });

  it('names every issue at once, each with its path', () => {
    expect(problemsOf({ rows: [], score: 7, note: 'x' })).toEqual([
      'rows: 0 entries, at least 1 required',
      'note: 1 character, at least 2 required',
      'score: 7 is over the 5 limit',
    ]);
  });
});

describe('listProblems', () => {
  it('gives one problem as it is and several numbered', () => {
    expect(listProblems(['a: wrong'])).toBe('a: wrong');
    expect(listProblems(['a: wrong', 'b: wrong'])).toBe(
      '2 problems: (1) a: wrong; (2) b: wrong',
    );
  });
});
