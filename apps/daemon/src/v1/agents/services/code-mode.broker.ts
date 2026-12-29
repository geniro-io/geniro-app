import { Injectable } from '@nestjs/common';

import type { ItemKind } from '../../runs/runs.types';
import type { ScriptPolicyPlace } from '../adapters/adapter.types';
import type { AgentAdapter } from '../adapters/agent-adapter';
import type { ChatApprovalMode } from '../chat.types';
import { HostSinkBroker } from './host-sink.broker';

/**
 * What a script's calls beside `geniro` (`fs`, `mcp`, `sh`) are held to for
 * one caller, read at each call so a chip moved mid-run applies to the next.
 */
export interface CodeModeCallerPolicy {
  mode: ChatApprovalMode;
  /** The run may only read (a reflection, its check). */
  readOnly: boolean;
  /** The caller's CLI, whose own permission rules and hooks a call is held to. */
  adapter: AgentAdapter;
  /** Where the caller's turn runs, for reading the CLI's settings — null when it has no folder. */
  place: ScriptPolicyPlace | null;
}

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
  /** The same for a CLI that may announce a call just after it ran it (`AdapterConfig.mcp.callAnnouncedWithinMs`). */
  awaitExecuteCall(caller: string, code: string): Promise<string | null>;
  /**
   * Hand the agent `text` as its next turn — the call `tool` it stopped
   * waiting for has finished — opening that turn with a geniro row naming
   * `tool`, never a message from the user.
   */
  deliverLater(caller: string, text: string, tool: string): Promise<void>;
  /** Whether {@link deliverLater} hands a result to this caller's running turn, rather than only once it has ended. */
  lateResultJoinsTurn(caller: string): boolean;
  /** Whether this caller's CLI is working by itself, with no turn of ours running. */
  betweenTurns(caller: string): boolean;
  /** This caller's running turn, the same object for as long as that turn runs and another for the next; null while none does. */
  turnOf(caller: string): object | null;
  /** The folder the caller's turn works in — what a script's `fs` calls read from — or null when it has none. */
  folder(caller: string): string | null;
  /**
   * The scratchpad the caller's CLI named for the session it is in now — each
   * conversation's own — or null when it named none or runs no process.
   */
  scratchpad(caller: string): string | null;
  /** What this caller's calls beside `geniro` are held to. */
  policy(caller: string): CodeModeCallerPolicy;
}

/** The rendezvous between `execute` and the turn that owns the run (`HostSinkBroker`). */
@Injectable()
export class CodeModeBroker extends HostSinkBroker<CodeModeSink> {
  /** This member's sink, or undefined when no turn of the run lent one. */
  sinkFor(runId: string, memberId: string): CodeModeSink | undefined {
    return this.sinkOf(runId, memberId);
  }
}
