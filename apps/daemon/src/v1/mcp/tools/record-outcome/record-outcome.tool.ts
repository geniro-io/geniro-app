import {
  type AnswerMessage,
  HOST_RECORD_OUTCOME_TOOL,
} from '../../../agents/chat.types';
import type { RunOutcomeBroker } from '../../../agents/services/run-outcome.broker';
import { rowOriginOf } from '../../../agents/utils/row-origin';
import type {
  McpCallContext,
  McpListContext,
  McpToolIndexHint,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { recordOutcomeInstructions } from './record-outcome.instructions';
import {
  answerMarkResultText,
  isThreadOutcomeCall,
  readRecordOutcome,
  readThreadOutcomeCall,
  recordOutcomeResultText,
  takeAnswer,
  threadOutcomeResultText,
  UNKNOWN_REPLY,
} from './record-outcome.reader';
import {
  recordOutcomeIndexHint,
  recordOutcomeSchema,
} from './record-outcome.schema';

/** `record_outcome` — record how this thread ended, or where one pull request of it stands. */
export class RecordOutcomeTool extends BaseMcpTool {
  readonly name = HOST_RECORD_OUTCOME_TOOL;

  constructor(private readonly outcomes: RunOutcomeBroker) {
    super();
  }

  protected isOffered({ runId, memberId }: McpListContext): boolean {
    return this.outcomes.canUse(runId, memberId);
  }

  protected instructions(): string {
    return recordOutcomeInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return recordOutcomeSchema();
  }

  protected catalogHint(): McpToolIndexHint {
    return recordOutcomeIndexHint();
  }

  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const taken = takeAnswer(args);
    if ('error' in taken) {
      return this.invalidArgs(taken.error);
    }
    const { answer, replyTo, rest } = taken;
    if (answer === null) {
      return this.record(rest, context);
    }
    if (Object.keys(rest).length === 0) {
      return this.markAnswer(answer, replyTo, context);
    }
    const recorded = await this.record(rest, context);
    if (recorded.isError) {
      return recorded;
    }
    const marked = await this.markAnswer(answer, replyTo, context);
    const text = [...recorded.content, ...marked.content]
      .map((part) => part.text)
      .join('\n');
    return { ...marked, ...recorded, content: [{ type: 'text', text }] };
  }

  private async markAnswer(
    answer: AnswerMessage,
    replyTo: string | null,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const marked = await this.outcomes.markAnswer(
      context.runId,
      context.memberId,
      context.caller,
      answer,
      rowOriginOf(context),
      replyTo,
    );
    return marked.status === 'unknown-reply'
      ? this.invalidArgs(UNKNOWN_REPLY)
      : this.answerTo(marked, answerMarkResultText(answer, replyTo, marked));
  }

  private async record(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const { runId, memberId, caller } = context;
    const origin = rowOriginOf(context);
    if (isThreadOutcomeCall(args)) {
      const thread = readThreadOutcomeCall(args);
      if ('error' in thread) {
        return this.invalidArgs(thread.error);
      }
      const recorded = await this.outcomes.recordThread(
        runId,
        memberId,
        caller,
        thread,
        origin,
      );
      return recorded.status === 'refused'
        ? this.invalidArgs(recorded.reason)
        : this.answerTo(recorded, threadOutcomeResultText(recorded));
    }
    const input = readRecordOutcome(args);
    if ('error' in input) {
      return this.invalidArgs(input.error);
    }
    const outcome = await this.outcomes.record(
      runId,
      memberId,
      caller,
      input,
      origin,
    );
    return outcome.status === 'refused'
      ? this.invalidArgs(outcome.reason)
      : this.answerTo(outcome, recordOutcomeResultText(outcome));
  }
}
