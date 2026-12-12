import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { toolInputSchema } from '../tools/tool-args';
import { jsonSchemaToTypeScript } from './json-schema-to-ts';

describe('jsonSchemaToTypeScript', () => {
  it('writes the type a tool schema describes, optional fields and descriptions included', () => {
    const schema = toolInputSchema(
      z.object({
        task_id: z.string().describe('The task to change.'),
        status: z.enum(['todo', 'done']).optional(),
        labels: z.array(z.string()).optional(),
        limit: z.number().int().nullable().optional(),
        meta: z.object({ pinned: z.boolean() }).optional(),
      }),
    );
    expect(jsonSchemaToTypeScript(schema)).toBe(
      [
        '{',
        '  /** The task to change. */',
        '  task_id: string;',
        '  status?: "todo" | "done";',
        '  labels?: string[];',
        '  /** integer */',
        '  limit?: number | null;',
        '  meta?: {',
        '    pinned: boolean;',
        '  };',
        '}',
      ].join('\n'),
    );
  });

  it('states the limits a type cannot, ignoring the bounds zod puts on every integer', () => {
    const schema = toolInputSchema(
      z.object({
        score: z.number().int().min(1).max(5).describe('How sure.'),
        rows: z.array(z.string()).min(1).max(6).optional(),
        note: z.string().min(1).max(120).optional(),
        ratio: z.number().positive().max(1).nullable().optional(),
      }),
    );

    expect(jsonSchemaToTypeScript(schema)).toBe(
      [
        '{',
        '  /** How sure. (integer, 1–5) */',
        '  score: number;',
        '  /** 1–6 items */',
        '  rows?: string[];',
        '  /** at most 120 characters */',
        '  note?: string;',
        '  /** more than 0, at most 1 */',
        '  ratio?: number | null;',
        '}',
      ].join('\n'),
    );
  });

  it('follows a $ref to its definition, and ends a schema that refers to itself', () => {
    const Kind = z.enum(['a', 'b']).meta({ id: 'SpecKind' });
    const schema = toolInputSchema(
      z.object({ kind: Kind.describe('Which.'), other: Kind }),
    );

    expect(jsonSchemaToTypeScript(schema)).toBe(
      [
        '{',
        '  /** Which. */',
        '  kind: "a" | "b";',
        '  other: "a" | "b";',
        '}',
      ].join('\n'),
    );
    expect(
      jsonSchemaToTypeScript({
        $defs: {
          node: {
            type: 'object',
            properties: { next: { $ref: '#/$defs/node' } },
          },
        },
        $ref: '#/$defs/node',
      }),
    ).toBe('{\n  next?: unknown;\n}');
  });

  it('reads a free-form object, a constant and an array of unions', () => {
    expect(
      jsonSchemaToTypeScript({
        type: 'object',
        properties: {
          kind: { const: 'bar' },
          values: { type: 'array', items: { type: ['string', 'number'] } },
          extra: { type: 'object', additionalProperties: { type: 'string' } },
        },
        required: ['kind'],
      }),
    ).toBe(
      [
        '{',
        '  kind: "bar";',
        '  values?: (string | number)[];',
        '  extra?: {',
        '    [key: string]: string;',
        '  };',
        '}',
      ].join('\n'),
    );
    expect(jsonSchemaToTypeScript({ type: 'object' })).toBe(
      'Record<string, unknown>',
    );
  });
});
