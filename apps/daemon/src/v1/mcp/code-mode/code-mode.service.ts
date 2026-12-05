import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';

import { claudeMcpOutputLimitChars } from '../../agents/adapters/claude/claude.const';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import {
  CodeModeBroker,
  type CodeModeSink,
} from '../../agents/services/code-mode.broker';
import {
  carriesBrowserCookies,
  maskBrowserCookies,
} from '../../agents/utils/host-browser';
import { hostEndpointPath } from '../../agents/utils/host-endpoint';
import { hostMcpServerName } from '../../agents/utils/host-question';
import { hostToolCallNames } from '../../agents/utils/host-tool';
import { unanswerablePayload } from '../../agents/utils/unanswerable';
import type {
  McpCallContext,
  McpTool,
  McpToolImage,
  McpToolResult,
} from '../mcp.types';
import { ToolFailureFlagsService } from '../services/tool-failure-flags.service';
import { serveToolCall } from '../utils/serve-tool-call';
import {
  type ApiFunction,
  describeFunction,
  offeredFunctions,
} from './api-catalog';
import { readScriptResult } from './script-result';
import {
  SCRIPT_LIMITS,
  type ScriptCallAnswer,
  type ScriptError,
  ScriptSandbox,
} from './script-sandbox';

/**
 * The share of the CLI's own tool-call deadline a script may spend before
 * `execute` answers with what is done — the call-broker's ceiling, for the
 * same reason: an answer that lands after the client gave up reaches nobody.
 */
const HAND_BACK_FRACTION = 0.8;

/** How much of a call's input the agent is shown when told which call settled. */
const CALL_LABEL_INPUT_CHARS = 200;

/** What `execute` answers, serialized as its text. */
export interface ExecuteAnswer {
  result?: unknown;
  logs: string[];
  calls: number;
  /** The names `geniro.describe` read, unique, in the order first read; absent when it read none. */
  described?: string[];
  error?: ScriptError;
  waiting?: { tool: string; card: string | null };
}

/** One call the script made that has not settled yet. */
interface PendingCall {
  tool: string;
  card: string | null;
  /** Resolves with what the agent is told once the call settles after `execute` answered; null when the answer is a message of its own. */
  settled: Promise<string | null>;
}

/** One `execute` call in flight: what its inner calls share. */
interface ScriptCall {
  context: McpCallContext;
  sink: CodeModeSink;
  functions: ReadonlyMap<string, ApiFunction>;
  serverName: string;
  rowPrefix: string;
  parentCallId: string | null;
  /** The agent's one line on what the script is for, put on every card its calls raise. */
  purpose: string | null;
  /** Trips the inner calls: the agent cancelled `execute`, or its request went away, before it answered. */
  innerStop: AbortController;
  pending: Map<number, PendingCall>;
  images: McpToolImage[];
  /** Writes one line into the script's `logs`. */
  log: (level: string, text: string) => void;
  calls: number;
  /** The names `geniro.describe` read, in the order first read. */
  described: Set<string>;
  /** Set once `execute` answered while calls were still pending. */
  handedBack: boolean;
  /** Stops the script itself; the calls it made go on unless `innerStop` trips. */
  stopScript: AbortController;
  /**
   * Set once the hand-back time passed: the script's next call of any kind
   * hands back at once, since whether it would wait is known only after it ran.
   */
  deadlinePassed: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function resultText(result: McpToolResult): string {
  return result.content.map((part) => part.text).join('\n');
}

/** The names the script read with `geniro.describe`, when it read any. */
function describedOf(script: ScriptCall): Pick<ExecuteAnswer, 'described'> {
  return script.described.size === 0
    ? {}
    : { described: [...script.described] };
}

/** A call as the agent wrote it, so two calls of one tool can be told apart. */
function callLabel(name: string, input: unknown): string {
  const shown = JSON.stringify(input);
  const cut =
    shown.length > CALL_LABEL_INPUT_CHARS
      ? `${shown.slice(0, CALL_LABEL_INPUT_CHARS)}…`
      : shown;
  return `geniro.${name}(${cut})`;
}

/** `text` cut to `limit` characters, saying how much was cut. */
export function capAnswer(text: string, limit: number): string {
  if (text.length <= limit) {
    return text;
  }
  const marker = (cut: number): string => `\n[truncated ${cut} chars]`;
  const keep = Math.max(0, limit - marker(text.length).length);
  return `${text.slice(0, keep)}${marker(text.length - keep)}`;
}

/**
 * Code mode: one `execute` call runs the agent's script, and every
 * `geniro.<tool>(input)` it makes goes through the same pipeline as a call
 * the CLI sends itself (`serveToolCall`), under the run's own approval rule
 * for that tool, and writes the same transcript rows — tagged with the
 * `execute` call they belong to (`parentCallId`).
 */
@Injectable()
export class CodeModeService {
  private readonly logger = new Logger(CodeModeService.name);

  constructor(
    private readonly sandbox: ScriptSandbox,
    private readonly sinks: CodeModeBroker,
    private readonly approvals: ApprovalRegistry,
    private readonly toolFailures: ToolFailureFlagsService,
    private readonly bus: AgentEventBus,
  ) {}

  async execute(
    code: string,
    context: McpCallContext,
    tools: readonly McpTool[],
    purpose: string | null = null,
  ): Promise<McpToolResult> {
    const sink = this.sinks.sinkFor(context.runId, context.memberId);
    if (sink === undefined) {
      return this.answer(
        {
          logs: [],
          calls: 0,
          error: {
            kind: 'runtime',
            message:
              'no turn of this agent is running, so a script has nobody to act for',
          },
        },
        [],
        null,
      );
    }
    const limit =
      sink.toolOutputLimitChars(context.caller) ??
      claudeMcpOutputLimitChars({});
    const deadlineMs = sink.toolCallDeadlineMs(context.caller);
    const logs: string[] = [];
    // Half the answer at most, so the result and the error still fit beside them.
    const logBudget = Math.floor(limit / 2);
    let logged = 0;
    const onLog = (level: string, text: string): void => {
      if (logged > logBudget) {
        return;
      }
      const line = level === 'log' ? text : `${level}: ${text}`;
      logged += line.length;
      logs.push(logged > logBudget ? '[logs truncated]' : line);
    };
    const parentCallId = sink.openExecuteCall(context.caller);
    const script: ScriptCall = {
      context,
      sink,
      functions: offeredFunctions(tools, context),
      serverName: hostMcpServerName(context.runId),
      rowPrefix: parentCallId ?? randomUUID(),
      parentCallId,
      purpose,
      innerStop: new AbortController(),
      pending: new Map(),
      images: [],
      log: onLog,
      calls: 0,
      described: new Set(),
      handedBack: false,
      stopScript: new AbortController(),
      deadlinePassed: false,
    };
    const answer = await context.whileCancellable(async (cancelled) => {
      const stop = script.stopScript;
      const stopAll = (): void => {
        if (!script.handedBack) {
          script.innerStop.abort();
        }
        stop.abort();
      };
      cancelled.addEventListener('abort', stopAll);
      context.gone?.addEventListener('abort', stopAll);
      let handBack: ReturnType<typeof setTimeout> | null = null;
      if (deadlineMs !== null) {
        handBack = setTimeout(
          () => {
            script.deadlinePassed = true;
            if (script.pending.size > 0) {
              this.handBackNow(script);
            }
          },
          Math.floor(deadlineMs * HAND_BACK_FRACTION),
        );
      }
      try {
        const outcome = await this.sandbox.run({
          code,
          names: [...script.functions.keys()],
          describes: Object.fromEntries(
            [...script.functions].map(([name, fn]) => [
              name,
              describeFunction(name, fn),
            ]),
          ),
          limits: SCRIPT_LIMITS,
          onCall: (name, input) => this.innerCall(script, name, input),
          onLog,
          onDescribe: (name) => {
            script.described.add(name);
          },
          signal: stop.signal,
        });
        if (script.handedBack) {
          return this.handBack(script, logs);
        }
        return outcome.ok
          ? {
              result: outcome.value,
              logs,
              calls: script.calls,
              ...describedOf(script),
            }
          : {
              logs,
              calls: script.calls,
              error: outcome.error,
              ...describedOf(script),
            };
      } finally {
        if (handBack !== null) {
          clearTimeout(handBack);
        }
        // A call the script started and never awaited must not run on after
        // the agent was told the script is over: its card closes, its wait ends.
        if (!script.handedBack) {
          script.innerStop.abort();
        }
        cancelled.removeEventListener('abort', stopAll);
        context.gone?.removeEventListener('abort', stopAll);
      }
    });
    return this.answer(answer, script.images, limit);
  }

  private handBackNow(script: ScriptCall): void {
    script.handedBack = true;
    script.stopScript.abort();
  }

  /**
   * `execute` answers while calls are still pending: each goes on, and the
   * agent is told its outcome as its next message once it settles, unless the
   * outcome is a message of its own.
   */
  private handBack(script: ScriptCall, logs: string[]): ExecuteAnswer {
    const waiting = [...script.pending.values()];
    for (const call of waiting) {
      void call.settled.then((text) =>
        text === null
          ? undefined
          : script.sink
              .deliverLater(script.context.caller, text)
              .catch((err: unknown) =>
                this.logger.error(
                  `run ${script.context.runId}: the result of geniro.${call.tool} could not be handed to the agent: ${err instanceof Error ? err.message : String(err)}`,
                ),
              ),
      );
    }
    const first = waiting[0];
    return {
      logs,
      calls: script.calls,
      error: {
        kind: 'waiting',
        message: `waiting for ${first?.card === null ? 'geniro.' + (first?.tool ?? '') + ' to finish' : "the user's decision"}: the script was stopped here; the result of each pending call arrives as your next message, so end your turn now and redo the rest of the script after it.`,
      },
      waiting: { tool: first?.tool ?? '', card: first?.card ?? null },
      ...describedOf(script),
    };
  }

  private async innerCall(
    script: ScriptCall,
    name: string,
    input: unknown,
  ): Promise<ScriptCallAnswer> {
    const fn = script.functions.get(name);
    if (fn === undefined) {
      return {
        ok: false,
        error: {
          kind: 'tool',
          message: `geniro.${name} is not offered to this agent`,
        },
      };
    }
    const index = ++script.calls;
    const args = isRecord(input) ? input : {};
    const rowId = `${script.rowPrefix}#${index}`;
    const mcpName = hostToolCallNames(script.serverName, name)[0] ?? name;
    const shown = carriesBrowserCookies(name) ? maskBrowserCookies(args) : args;
    const tag =
      script.parentCallId === null ? {} : { parentCallId: script.parentCallId };
    const caller = script.context.caller;
    await script.sink.persist(caller, 'tool_call', null, {
      id: rowId,
      name: mcpName,
      input: shown,
      ...tag,
    });
    const pending: PendingCall = {
      tool: name,
      card: null,
      settled: Promise.resolve(''),
    };
    const run = this.decideAndServe(script, fn, {
      index,
      name,
      mcpName,
      args,
      pending,
    });
    const label = callLabel(name, shown);
    pending.settled = run.then(({ text, ran, result }) => {
      if (result?.answerFollows === true) {
        return null;
      }
      return ran
        ? `The ${label} call your execute script was waiting on has finished: ${text}`
        : `${label}, which your execute script was waiting on, did not run: ${text}`;
    });
    script.pending.set(index, pending);
    if (script.deadlinePassed && !script.handedBack) {
      this.handBackNow(script);
    }
    try {
      const { result, text, ran } = await run;
      await script.sink
        .persist(caller, 'tool_result', null, {
          id: rowId,
          name: mcpName,
          result: text,
          isError: result?.isError ?? !ran,
          ...tag,
        })
        .catch((err: unknown) =>
          this.logger.error(
            `run ${script.context.runId}: the result row of geniro.${name} could not be written: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
      if (!ran) {
        return { ok: false, error: { kind: 'denied', message: text } };
      }
      if (result !== null && result.images !== undefined) {
        script.images.push(...result.images);
      }
      if (result !== null && result.isError) {
        return { ok: false, error: { kind: 'tool', message: text } };
      }
      const { value, note } = readScriptResult(text);
      if (note !== null) {
        script.log('log', `geniro.${name}: ${note}`);
      }
      return { ok: true, value };
    } finally {
      script.pending.delete(index);
    }
  }

  /**
   * Hold the call to the run's rule — a card when it asks — then serve it.
   * Never rejects: a call that threw inside Geniro is an error answer, so its
   * row is closed and the agent hears of it, after a hand-back too.
   */
  private async decideAndServe(
    script: ScriptCall,
    fn: ApiFunction,
    call: {
      index: number;
      name: string;
      mcpName: string;
      args: Record<string, unknown>;
      pending: PendingCall;
    },
  ): Promise<{ result: McpToolResult | null; text: string; ran: boolean }> {
    try {
      return await this.holdAndServe(script, fn, call);
    } catch (err) {
      this.logger.error(
        `run ${script.context.runId}: geniro.${call.name} failed inside a script: ${err instanceof Error ? err.message : String(err)}`,
      );
      const text = `geniro.${call.name} failed inside Geniro`;
      return {
        result: { content: [{ type: 'text', text }], isError: true },
        text,
        ran: true,
      };
    }
  }

  private async holdAndServe(
    script: ScriptCall,
    fn: ApiFunction,
    call: {
      index: number;
      name: string;
      mcpName: string;
      args: Record<string, unknown>;
      pending: PendingCall;
    },
  ): Promise<{ result: McpToolResult | null; text: string; ran: boolean }> {
    const { context, sink } = script;
    const { index, name, mcpName, args } = call;
    const decision = sink.decide(context.caller, mcpName, args);
    const allowed = decision === null ? await this.ask(script, call) : decision;
    if (!allowed) {
      return {
        result: null,
        text:
          decision === false
            ? `geniro.${name} is not allowed in this chat`
            : `the user denied geniro.${name}`,
        ran: false,
      };
    }
    const inner: McpCallContext = {
      runId: context.runId,
      memberId: context.memberId,
      conversationId: context.conversationId,
      caller: context.caller,
      requestId: `${String(context.requestId)}#${index}`,
      gone: script.innerStop.signal,
      remote: context.remote,
      whileCancellable: (call) => call(script.innerStop.signal),
    };
    const result = await serveToolCall(
      { toolFailures: this.toolFailures, bus: this.bus },
      fn.tool,
      args,
      inner,
      {
        runId: context.runId,
        memberId: context.memberId,
        conversationId: context.conversationId,
        caller: context.caller,
        endpointPath: hostEndpointPath(
          context.runId,
          context.memberId,
          context.conversationId,
        ),
        tool: name,
        startedAt: Date.now(),
      },
    );
    return { result, text: resultText(result), ran: true };
  }

  /**
   * Put one call to the user on the card the CLI path draws for it, and
   * resolve with their verdict. Tracked `deferred`, so the card outlives the
   * turn: after a hand-back the agent's turn ends while the card still waits,
   * and its press runs the call. From the hand-back on it also `standing`, so
   * the turn another answer starts does not retire it.
   */
  private ask(
    script: ScriptCall,
    {
      index,
      mcpName,
      args,
      pending,
    }: {
      index: number;
      mcpName: string;
      args: Record<string, unknown>;
      pending: PendingCall;
    },
  ): Promise<boolean> {
    const { context, sink } = script;
    const cardId = this.approvals.mintCardId(`${script.rowPrefix}#${index}`);
    pending.card = cardId;
    return new Promise<boolean>((resolve, reject) => {
      const shown = carriesBrowserCookies(mcpName)
        ? maskBrowserCookies(args)
        : args;
      sink
        .persist(context.caller, 'approval_request', null, {
          id: cardId,
          toolName: mcpName,
          input: shown,
          ...(script.parentCallId === null
            ? {}
            : { parentCallId: script.parentCallId }),
          ...(script.purpose === null ? {} : { scriptPurpose: script.purpose }),
        })
        .then(() => {
          const onStop = (): void => {
            const dropped = this.approvals.abandon(context.runId, cardId);
            if (dropped === null) {
              return;
            }
            void sink
              .persist(context.caller, 'unanswerable', null, {
                ...unanswerablePayload(dropped),
              })
              .catch(() => {});
            sink.announceAwaiting();
            resolve(false);
          };
          this.approvals.track({
            runId: context.runId,
            memberId: context.memberId,
            requestId: cardId,
            toolName: mcpName,
            input: args,
            question: false,
            deferred: true,
            get standing(): boolean {
              return script.handedBack;
            },
            respond: (allow) => {
              script.innerStop.signal.removeEventListener('abort', onStop);
              void sink
                .persist(context.caller, 'approval_verdict', null, {
                  id: cardId,
                  allow,
                })
                .catch((err: unknown) =>
                  this.logger.error(
                    `run ${context.runId}: the verdict on ${mcpName} could not be written: ${err instanceof Error ? err.message : String(err)}`,
                  ),
                );
              resolve(allow);
              sink.announceAwaiting();
              return true;
            },
          });
          script.innerStop.signal.addEventListener('abort', onStop, {
            once: true,
          });
          sink.announceAwaiting();
        })
        .catch(reject);
    });
  }

  private answer(
    answer: ExecuteAnswer,
    images: McpToolImage[],
    limit: number | null,
  ): McpToolResult {
    const text = JSON.stringify(answer);
    return {
      content: [
        { type: 'text', text: limit === null ? text : capAnswer(text, limit) },
      ],
      isError: answer.error !== undefined && answer.error.kind !== 'waiting',
      ...(images.length === 0 ? {} : { images }),
    };
  }
}
