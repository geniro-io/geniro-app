import { describe, expect, it } from 'vitest';

import {
  TOOL_CALL_HAND_BACK_FRACTION,
  toolCallHandBackMs,
} from './tool-call-hand-back';

describe('toolCallHandBackMs', () => {
  it('is 0.8 of the CLI’s own deadline, whole milliseconds', () => {
    expect(TOOL_CALL_HAND_BACK_FRACTION).toBe(0.8);
    expect(toolCallHandBackMs(60_000)).toBe(48_000);
    expect(toolCallHandBackMs(300_000)).toBe(240_000);
    expect(toolCallHandBackMs(1_001)).toBe(800);
  });
});
