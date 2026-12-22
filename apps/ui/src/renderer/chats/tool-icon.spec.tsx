import { describe, expect, it } from 'vitest';

import { TOOL_OPERATION_META, toolRowAccent } from './tool-icon';
import type { ToolOperation } from './tool-kind';

/**
 * The ROW stripe, a different question from the glyph: the glyph says WHICH
 * operation, the stripe says what that operation COST. `execute` and `edit`
 * share one on purpose — both are the agent changing something, and this
 * transcript's colour rule is that a hue names a consequence rather than a
 * category, so a hue per operation would make the stripe decoration.
 */
describe('toolRowAccent', () => {
  it('gives a failed call the neutral stripe whatever it would have done', () => {
    expect(toolRowAccent({ name: 'Bash' }, true)).toBe(
      toolRowAccent({ name: 'Read' }),
    );
  });

});
