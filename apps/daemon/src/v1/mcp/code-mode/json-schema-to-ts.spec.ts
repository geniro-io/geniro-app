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
        '  limit?: number | null;',
        '  meta?: {',
        '    pinned: boolean;',
        '  };',
        '}',
      ].join('\n'),
    );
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
