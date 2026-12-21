import { describe, expect, it } from 'vitest';

import { readExecute } from './execute.reader';
import { executeSchema } from './execute.schema';

describe('readExecute', () => {
  it('reads a script sent as script, the name agents most often guess', () => {
    expect(
      readExecute({ script: 'return 1', description: 'Count one' }),
    ).toEqual({
      ok: true,
      query: { code: 'return 1', description: 'Count one' },
    });
  });

  it('refuses code and script that disagree', () => {
    const read = readExecute({ code: 'return 1', script: 'return 2' });

    expect(read.ok).toBe(false);
  });

  it.each([
    ['no script at all', { description: 'Nothing' }],
    ['an empty script', { script: '' }],
    ['an empty code', { code: '' }],
  ])('refuses %s, naming both fields', (_case, args) => {
    const read = readExecute(args);

    expect(read.ok).toBe(false);
    expect(read.ok ? '' : read.error).toContain(
      'no script: send it as `code` (or `script`), a non-empty string',
    );
  });

  it('declares script in the schema, so a client that checks arguments itself sends it on', () => {
    const schema = executeSchema() as {
      properties: Record<string, { description?: string }>;
      required?: string[];
      additionalProperties?: boolean;
    };

    expect(schema.properties.script?.description).toBe(
      'Same as `code` — send one of them.',
    );
    expect(schema.required ?? []).not.toContain('code');
    expect(schema.additionalProperties).toBe(false);
  });
});
