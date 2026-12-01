import { Injectable, Logger } from '@nestjs/common';

import type {
  HostResourceCard,
  HostResourceCardTool,
  HostResourceOutcome,
} from '../chat.types';

/** Who is asking for a card: the run, and the member whose turn calls the tool. */
export interface ResourceCardContext {
  runId: string;
  memberId: string;
}

/** What a pressed card's write is given beside its plan. */
export interface ResourceCardPress {
  runId: string;
  /** The card's `approval_request` id. */
  requestId: string;
  /** What the verdict carried, when anything. */
  answer?: string;
}

/**
 * A card, or why none is drawn. A refusal is the write's own check run before
 * the card, so the user is never asked to approve a write that would fail.
 */
export type ResourceCardPrepared =
  | { ok: true; card: HostResourceCard }
  | { ok: false; code: string; message: string };

/**
 * One resource tool's card and write, provided by the module that owns the
 * resource (`v1/projects`, `v1/tasks`, `v1/teams`, `v1/plugins`,
 * `v1/app-settings`, and this module for groups), since `v1/agents` imports
 * none of them.
 */
export interface ResourceCardAdapter<TArgs = unknown> {
  readonly toolName: HostResourceCardTool;
  /** Runs the write's own checks and builds the card; never writes. */
  prepare(
    args: TArgs,
    context: ResourceCardContext,
  ): Promise<ResourceCardPrepared>;
  /**
   * The press's write. Re-checks what the card pinned in `plan` and answers
   * `not-saved` when the target moved since; never throws for a refusal.
   */
  write(
    plan: Record<string, unknown>,
    press: ResourceCardPress,
  ): Promise<HostResourceOutcome>;
}

/** The registry every resource tool prepares through and every press writes through. */
@Injectable()
export class ResourceCardService {
  private readonly logger = new Logger(ResourceCardService.name);
  private readonly adapters = new Map<
    HostResourceCardTool,
    ResourceCardAdapter
  >();

  register<TArgs>(adapter: ResourceCardAdapter<TArgs>): void {
    this.adapters.set(adapter.toolName, adapter);
  }

  async prepare(
    toolName: HostResourceCardTool,
    args: unknown,
    context: ResourceCardContext,
  ): Promise<ResourceCardPrepared> {
    const adapter = this.adapters.get(toolName);
    if (adapter === undefined) {
      return {
        ok: false,
        code: 'UNAVAILABLE',
        message: `this daemon cannot run ${toolName}`,
      };
    }
    return adapter.prepare(args, context);
  }

  /** A pressed card's write; a throw is logged and answered `not-saved`. */
  async write(
    card: HostResourceCard,
    press: ResourceCardPress,
  ): Promise<HostResourceOutcome> {
    const adapter = this.adapters.get(card.toolName);
    if (adapter === undefined) {
      return {
        status: 'not-saved',
        reason: `this daemon cannot run ${card.toolName}`,
      };
    }
    try {
      return await adapter.write(card.plan, press);
    } catch (error) {
      this.logger.error(
        `run ${press.runId} could not write ${card.toolName}: ${error instanceof Error ? error.message : String(error)}`,
      );
      return {
        status: 'not-saved',
        reason: 'the change could not be written',
        failure: 'internal',
      };
    }
  }
}
