import { Injectable } from '@nestjs/common';

import type { ItemKind } from '../../runs/runs.types';
import { HostSinkBroker } from './host-sink.broker';

/**
 * What a turn lends a code-mode script: the run's own rules and writers, for
 * the calls the script makes on the agent's behalf. Every function takes the
 * CALLER (`callerKey`), since one team member may speak in several
 * conversations at once.
 */
export interface CodeModeSink {
  /** The caller's CLI: how long its MCP client holds one tool call (`AdapterConfig.mcp`). */
  toolCallDeadlineMs(caller: string): number | null;
  /** The caller's CLI: the longest tool answer its client keeps, or null when not known. */
  toolOutputLimitChars(caller: string): number | null;
  /**
   * The run's approval rule for one call, by its MCP name
   * (`mcp__<server>__<tool>`): true runs it, false refuses it, null puts it to
   * the user on a card — exactly what the turn answers when its CLI asks.
   */
  decide(caller: string, toolName: string, input: unknown): boolean | null;
  /** Write one transcript row the way the turn writes its own, and return its seq. */
  persist(
    caller: string,
    kind: ItemKind,
    role: string | null,
    payload: Record<string, unknown>,
  ): Promise<number>;
  /** Re-read the run's "waiting for you" badge after a card was raised or answered. */
  announceAwaiting(): void;
  /**
   * The id of the `execute` call this caller has open that sent `code`, as its
   * transcript row names it, claimed for this script — null when none is.
   */
  openExecuteCall(caller: string, code: string): string | null;
  /**
   * Hand the agent `text` as its next turn — a call it stopped waiting for has
   * finished — opening that turn with a geniro row saying `notice`, never a
   * message from the user.
   */
  deliverLater(caller: string, text: string, notice: string): Promise<void>;
  /** The folder the caller's turn works in — what a script's `fs` calls read from — or null when it has none. */
  folder(caller: string): string | null;
}

/** The rendezvous between `execute` and the turn that owns the run (`HostSinkBroker`). */
@Injectable()
export class CodeModeBroker extends HostSinkBroker<CodeModeSink> {
  /** This member's sink, or undefined when no turn of the run lent one. */
  sinkFor(runId: string, memberId: string): CodeModeSink | undefined {
    return this.sinkOf(runId, memberId);
  }
}
