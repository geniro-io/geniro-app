import { Logger } from '@nestjs/common';

import type { HostResourceCardTool } from '../../agents/chat.types';
import type { ResourceCardBroker } from '../../agents/services/resource-card.broker';
import type { ResourceCardService } from '../../agents/services/resource-card.service';
import { hostResourceResultText } from '../../agents/utils/host-resource-card';
import { rowOriginOf } from '../../agents/utils/row-origin';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
  ToolArgs,
} from '../mcp.types';
import { BaseMcpTool } from './base-mcp-tool';

/**
 * The base of every resource tool (`save_project`, `delete_team`, …): read
 * the arguments, let the owning module's adapter run the write's own checks
 * and build the card (a write that would fail is refused with no card), then
 * park on the card in every approval mode. Offered wherever the resource card
 * sink is: a chat's turn, and a team run's lead in its own conversation.
 */
export abstract class ResourceCardTool<TArgs> extends BaseMcpTool {
  abstract override readonly name: HostResourceCardTool;
  private readonly logger = new Logger(this.constructor.name);

  constructor(
    protected readonly cards: ResourceCardBroker,
    protected readonly resources: ResourceCardService,
  ) {
    super();
  }

  /** The tool's own argument reader (its `.reader.ts`). */
  protected abstract readArgs(args: Record<string, unknown>): ToolArgs<TArgs>;

  /**
   * What the card is prepared from: the arguments read, with what only the
   * call knows (whose places it reaches) added by a tool that needs it, or
   * why the call is refused before any card.
   */
  protected async withCaller(
    query: TArgs,
    _context: McpCallContext,
  ): Promise<ToolArgs<TArgs>> {
    return { ok: true, query };
  }

  protected isOffered({
    runId,
    memberId,
    conversationId,
  }: McpListContext): boolean {
    return this.cards.canPropose(runId, memberId, conversationId);
  }

  /** Whether this listing's call returns at once (a deferred card). */
  protected answersAtOnce({ runId, memberId }: McpListContext): boolean {
    return this.cards.answersAtOnce(runId, memberId);
  }

  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const { runId, memberId } = context;
    if (!this.isOffered(context)) {
      return this.text(
        'Nothing changed: this tool is offered in a chat, or to the lead of a team run in its own conversation, and no such turn is running here.',
        true,
      );
    }
    const read = this.readArgs(args);
    if (!read.ok) {
      return this.invalidArgs(read.error);
    }
    try {
      const called = await this.withCaller(read.query, context);
      if (!called.ok) {
        return this.text(called.error, true);
      }
      const prepared = await this.resources.prepare(this.name, called.query, {
        runId,
        memberId,
      });
      if (!prepared.ok) {
        return this.text(`${prepared.code}: ${prepared.message}`, true);
      }
      const outcome = await context.whileCancellable((signal) =>
        this.cards.propose(
          runId,
          memberId,
          prepared.card,
          signal,
          rowOriginOf(context),
        ),
      );
      return this.answerTo(
        outcome,
        hostResourceResultText(outcome, prepared.card),
        outcome.status === 'not-saved' || outcome.status === 'unavailable',
      );
    } catch (error) {
      this.logger.error(
        `run ${runId} could not raise ${this.name}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return this.failedInGeniro(
        `${this.name} failed internally — nothing changed.`,
      );
    }
  }
}

/** The sentence every resource tool's description ends its wait with. */
export function resourceCardWait(
  answersAtOnce: boolean,
  primary: string,
): string {
  return answersAtOnce
    ? `It puts a card on the user's screen and returns at once: END YOUR TURN, and the user's ${primary} or Decline arrives as your next message. `
    : `It puts a card on the user's screen and waits until the user presses ${primary} or Decline; nothing changes without that press, in every approval mode. `;
}
