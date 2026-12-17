import { describe, expect, it } from 'vitest';

import { readExecute } from './execute.reader';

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

  it('still refuses a call with no script at all', () => {
    expect(readExecute({ description: 'Nothing' }).ok).toBe(false);
  });
});
