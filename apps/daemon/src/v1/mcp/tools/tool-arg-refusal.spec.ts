import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { readToolArgs } from './tool-args';

const ITEM = z
  .object({ text: z.string(), source: z.enum(['user', 'agent']) })
  .strict();
const SCHEMA = z
  .object({
    action: z.enum(['add', 'list']),
    goals: z.array(ITEM).min(1).optional(),
    id: z.string().optional(),
  })
  .strict();

function refusalOf(args: Record<string, unknown>, example?: string): string {
  const read = readToolArgs(SCHEMA, args, { example });
  if (read.ok) {
    throw new Error('the arguments were accepted');
  }
  return read.error;
}

describe('the refusal of a tool call whose arguments do not fit', () => {
  it('names an unknown argument and what the tool takes, on one line', () => {
    const refusal = refusalOf({ action: 'add', title: 'Shipped' });
    expect(refusal).toBe(
      "unknown argument 'title' — this tool takes 'action', 'goals', 'id'",
    );
  });

  it('names an unknown argument inside a list item with the names an item takes', () => {
    expect(
      refusalOf({
        action: 'add',
        goals: [{ text: 'x', source: 'agent', note: 1 }],
      }),
    ).toBe("goals.0: unknown argument 'note' — each takes 'text', 'source'");
  });

  it('says a missing argument is required and what it expects', () => {
    expect(refusalOf({ action: 'add', goals: [{ source: 'agent' }] })).toBe(
      'goals.0.text is required — expected string',
    );
  });

  it('says which values an argument takes', () => {
    expect(refusalOf({ action: 'drop' })).toBe(
      'action: expected one of "add"|"list"',
    );
  });

  it('counts several problems and numbers them', () => {
    expect(refusalOf({ action: 'drop', title: 'x' })).toBe(
      "2 problems: (1) action: expected one of \"add\"|\"list\"; (2) unknown argument 'title' — this tool takes 'action', 'goals', 'id'",
    );
  });

  it('ends with a correct call when the reader has one', () => {
    expect(
      refusalOf({ action: 'add', title: 'x' }, '{"action":"list"}'),
    ).toMatch(/; for example \{"action":"list"\}$/);
  });

  it('keeps the index and the allowed values when a list item is the wrong one of a union', () => {
    const kinds = z.enum(['fact', 'decision']);
    const schema = z
      .object({ kind: z.union([kinds, z.array(kinds)]).optional() })
      .strict();
    const refusal = (args: Record<string, unknown>): string => {
      const read = readToolArgs(schema, args);
      if (read.ok) {
        throw new Error('the arguments were accepted');
      }
      return read.error;
    };

    expect(refusal({ kind: ['fact', 'invalid-kind'] })).toBe(
      'kind.1: expected one of "fact"|"decision"',
    );
    expect(refusal({ kind: 'invalid-kind' })).toBe(
      'kind: expected one of "fact"|"decision" or kind: expected array, received string',
    );
    expect(refusal({ kind: 7 })).toBe(
      'kind: expected one of "fact"|"decision" or kind: expected array, received number',
    );
  });

  it('keeps a line break in an unknown argument name from breaking the one line', () => {
    const refusal = refusalOf({
      action: 'add',
      'title\nmore': 1,
      'a\r\nb': 2,
      'c\u2028d': 3,
    });
    expect(refusal).toBe(
      "unknown arguments 'title\\nmore', 'a\\r\\nb', 'c\\u2028d' — this tool takes 'action', 'goals', 'id'",
    );
    expect(refusal).not.toMatch(/[\r\n\u2028\u2029]/);
  });

  it('is never a list of raw issues', () => {
    for (const args of [{}, { action: 'add', id: 4 }, { action: 'x', y: 1 }]) {
      const refusal = refusalOf(args);
      expect(refusal).not.toMatch(/^\s*[[{]/);
      expect(refusal).not.toContain('\n');
      expect(refusal).not.toContain('"code"');
    }
  });

  it('accepts what fits, null for an unset optional argument included', () => {
    expect(readToolArgs(SCHEMA, { action: 'list', id: null }).ok).toBe(true);
  });
});
