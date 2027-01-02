import { HOST_ANSWER_QUESTION_TOOL } from '../../../agents/chat.types';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { CommandCenterMcpTool } from '../command-center-mcp-tool';
import { answerQuestionInstructions } from './answer-question.instructions';
import {
  answerQuestionResultText,
  readAnswerQuestionArgs,
} from './answer-question.reader';
import { answerQuestionSchema } from './answer-question.schema';

/** `answer_question` — offered only to the command center's manager and a project's own chat. */
export class AnswerQuestionTool extends CommandCenterMcpTool {
  readonly name = HOST_ANSWER_QUESTION_TOOL;

  protected isOffered({ runId, memberId }: McpListContext): boolean {
    return this.managers.canReachThreads(runId, memberId);
  }

  protected instructions(): string {
    return answerQuestionInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return answerQuestionSchema();
  }

  protected run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    return this.ask(
      readAnswerQuestionArgs(args),
      (input) => this.ops.answerQuestion(runId, input),
      (answer) => this.text(answerQuestionResultText(answer)),
    );
  }
}
