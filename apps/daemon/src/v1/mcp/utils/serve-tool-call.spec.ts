import { describe, expect, it } from 'vitest';

import type { McpToolResult } from '../mcp.types';
import { wireResult } from './serve-tool-call';

describe('wireResult', () => {
  it('keeps the failure and the answer-follows marks off the MCP wire', () => {
    const result: McpToolResult = {
      content: [{ type: 'text', text: 'posted' }],
      isError: false,
      failure: 'internal',
      answerFollows: true,
    };

    const wire = wireResult(result);

    expect(wire).toEqual({
      content: [{ type: 'text', text: 'posted' }],
      isError: false,
    });
  });
});
