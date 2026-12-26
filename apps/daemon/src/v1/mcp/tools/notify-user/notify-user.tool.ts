import { HOST_NOTIFY_TOOL } from '../../../agents/chat.types';
import type { NotifyBroker } from '../../../agents/services/notify.broker';
import { rowOriginOf } from '../../../agents/utils/row-origin';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { notifyUserInstructions } from './notify-user.instructions';
import {
  hostNotifyResultText,
  readHostNotify,
  readHostNotifyAction,
} from './notify-user.reader';
import { notifyUserSchema } from './notify-user.schema';

/** `notify_user` — the agent raises a flag for something the user must decide, check, try or do. */
export class NotifyUserTool extends BaseMcpTool {
  readonly name = HOST_NOTIFY_TOOL;

  constructor(private readonly notices: NotifyBroker) {
    super();
  }

  protected isOffered({
    runId,
    memberId,
    conversationId,
  }: McpListContext): boolean {
    return this.notices.canNotify(runId, memberId, conversationId);
  }

  protected instructions(): string {
    return notifyUserInstructions();
  }

  protected inputSchema(): Record<string, unknown> {
    return notifyUserSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const { runId, memberId, caller } = context;
    // A call is not checked against the listing, so the gate is asked again.
    if (!this.isOffered(context)) {
      return this.text(
        this.notices.holdsSink(runId, memberId)
          ? 'Not raised: you can raise this flag only during your own turn, in your own conversation with the user.'
          : 'Not raised: only the lead of a team run can raise this flag for the user.',
        true,
      );
    }
    const message = readHostNotify(args);
    // A notification with nothing in it is only ever a mistake, so it is
    // answered as a malformed call rather than sent as a blank banner.
    if (message === null) {
      return this.invalidArgs("'message' must be a non-empty string.");
    }
    const outcome = await this.notices.notify(
      runId,
      memberId,
      caller,
      message,
      rowOriginOf(context),
      readHostNotifyAction(args),
    );
    // An unavailable channel is an answer, not a failure — the agent can
    // still say it in its reply.
    return this.answerTo(outcome, hostNotifyResultText(outcome));
  }
}
