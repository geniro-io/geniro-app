import { HOST_ANSWER_QUESTION_TOOL } from '../../../agents/chat.types';
import type { CommandCenterBroker } from '../../../agents/services/command-center.broker';
import type { CommandCenterOpsBroker } from '../../../agents/services/command-center-ops.broker';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { answerQuestionInstructions } from './answer-question.instructions';
import {
  answerQuestionResultText,
  readAnswerQuestionArgs,
} from './answer-question.reader';
import { answerQuestionSchema } from './answer-question.schema';

/**
 * `answer_question` — offered only to the command center's manager and a project's own chat.
 * `tools/call` skips `isOffered`, so the command center refuses any other run
 * from its row.
 */
export class AnswerQuestionTool extends BaseMcpTool {
  readonly name = HOST_ANSWER_QUESTION_TOOL;

  constructor(
    private readonly managers: CommandCenterBroker,
    private readonly ops: CommandCenterOpsBroker,
  ) {
    super();
  }

  protected isOffered({ runId, memberId }: McpListContext): boolean {
    return this.managers.canReachThreads(runId, memberId);
  }

  protected instructions(): string {
    return answerQuestionInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return answerQuestionSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readAnswerQuestionArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const answer = await this.ops.answerQuestion(runId, read.query);
    return 'error' in answer
      ? this.text(answer.error, true)
      : this.text(answerQuestionResultText(answer));
  }
}
