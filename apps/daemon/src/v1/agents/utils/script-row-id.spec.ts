import { describe, expect, it } from 'vitest';

import { isScriptRowId, scriptRowId } from './script-row-id';

describe('script row ids', () => {
  it('recognises every id scriptRowId makes', () => {
    expect(isScriptRowId(scriptRowId('toolu_01AbC', 0))).toBe(true);
    expect(
      isScriptRowId(scriptRowId('3f2a9c1e-77d0-4b0e-9a51-0c2f1d4e5b6a', 12)),
    ).toBe(true);
  });

  it("rejects a CLI's own call ids and ids that only look alike", () => {
    for (const id of [
      'toolu_01XyZ',
      'toolu_cc_01XyZ',
      'call_9f8e7d',
      '#3',
      'abc#',
      'abc#1x',
      'abc#-1',
    ]) {
      expect(isScriptRowId(id), id).toBe(false);
    }
  });
});
