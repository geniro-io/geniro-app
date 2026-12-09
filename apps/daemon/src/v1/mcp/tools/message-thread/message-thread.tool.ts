import { BaseException } from '@packages/common';

import { HOST_MESSAGE_THREAD_TOOL } from '../../../agents/chat.types';
import { rowOriginOf } from '../../../agents/utils/row-origin';
import type { ThreadDeliveryService } from '../../../teams/services/thread-delivery.service';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { offersThreadTools, type ThreadToolGates } from '../thread-tools-offer';
import { messageThreadInstructions } from './message-thread.instructions';
import {
  messageThreadResultText,
  readMessageThreadArgs,
} from './message-thread.reader';
import { messageThreadSchema } from './message-thread.schema';

/**
 * `message_thread` — one short message to another thread. Deliberately not
 * auto-approved anywhere: outside `auto` the sender's ordinary permission card
 * is the user's one look at the text, and the receiver's mode changes nothing.
 * `tools/call` skips `isOffered`, so `run` refuses from the run row as well.
 */
export class MessageThreadTool extends BaseMcpTool {
  readonly name = HOST_MESSAGE_THREAD_TOOL;

  constructor(
    private readonly threads: ThreadDeliveryService,
    private readonly gates: ThreadToolGates,
  ) {
    super();
  }

  protected isOffered(context: McpListContext): boolean {
    return offersThreadTools(this.gates, context);
  }

  protected instructions(): string {
    return messageThreadInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return messageThreadSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const { runId, memberId, conversationId, caller } = context;
    const read = readMessageThreadArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    try {
      const target = await this.threads.senderTarget(runId);
      if (target === null) {
        return this.text('This chat does not reach other threads.', true);
      }
      return this.text(
        messageThreadResultText(
          await this.threads.send({
            from: { runId, memberId, conversationId, caller, target },
            toRunId: read.query.thread,
            text: read.query.message,
            origin: rowOriginOf(context),
          }),
        ),
      );
    } catch (error) {
      if (error instanceof BaseException) {
        return this.text(`${error.errorCode}: ${error.message}`, true);
      }
      return this.failedInGeniro(
        `${this.name} failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
}
