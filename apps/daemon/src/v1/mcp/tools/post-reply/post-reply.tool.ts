import { HOST_POST_REPLY_TOOL } from '../../../agents/chat.types';
import type { OutsideReplyBroker } from '../../../agents/services/outside-reply.broker';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { postReplyInstructions } from './post-reply.instructions';
import { postReplyResultText, readPostReplyArgs } from './post-reply.reader';
import { postReplySchema } from './post-reply.schema';

/** `post_reply` — an answer in the messenger thread that started the chat, before the turn ends. */
export class PostReplyTool extends BaseMcpTool {
  readonly name = HOST_POST_REPLY_TOOL;

  constructor(private readonly replies: OutsideReplyBroker) {
    super();
  }

  /** Only the chat's own flow answers the user; a member answering a call answers its caller. */
  protected isOffered({ runId, conversationId }: McpListContext): boolean {
    return conversationId === null && this.replies.offers(runId);
  }

  protected instructions(): string {
    return postReplyInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return postReplySchema();
  }

  protected async run(
    args: Record<string, unknown>,
    { runId }: McpCallContext,
  ): Promise<McpToolResult> {
    const read = readPostReplyArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    const answer = await this.replies.reply(runId, read.query.text);
    const text = postReplyResultText(answer);
    return answer.status === 'failed'
      ? this.failedInGeniro(text)
      : this.text(text, answer.status === 'refused');
  }
}
