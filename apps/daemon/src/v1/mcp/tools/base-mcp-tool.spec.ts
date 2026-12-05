import { describe, expect, it } from 'vitest';

import type { McpToolResult } from '../mcp.types';
import { BaseMcpTool } from './base-mcp-tool';

class AnswerTool extends BaseMcpTool {
  readonly name = 'answer_tool';

  protected isOffered(): boolean {
    return true;
  }

  protected instructions(): string {
    return 'answer_tool.';
  }

  protected inputSchema(): Record<string, unknown> {
    return { type: 'object', properties: {} };
  }

  protected run(): Promise<McpToolResult> {
    return Promise.resolve(this.text('unused'));
  }

  answer(outcome: object): McpToolResult {
    return this.answerTo(outcome, 'the answer');
  }
}

describe('BaseMcpTool.answerTo', () => {
  it('marks an answer to a posted outcome, whose verdict starts its own turn', () => {
    expect(new AnswerTool().answer({ status: 'posted' })).toMatchObject({
      answerFollows: true,
    });
  });

  it('leaves the mark off an answer to any other outcome', () => {
    expect(
      new AnswerTool().answer({ status: 'unavailable', reason: 'refused' }),
    ).not.toHaveProperty('answerFollows');
  });
});
