import { describe, expect, it } from 'vitest';

import type { McpToolResult } from '../mcp.types';
import { wireResult } from './serve-tool-call';

describe('wireResult', () => {
  it('keeps the failure, answer-follows and failed-in-call marks off the MCP wire', () => {
    const result: McpToolResult = {
      content: [{ type: 'text', text: 'posted' }],
      isError: false,
      failure: 'internal',
      answerFollows: true,
      failedInCall: true,
    };

    const wire = wireResult(result);

    expect(wire).toEqual({
      content: [{ type: 'text', text: 'posted' }],
      isError: false,
    });
  });
});
