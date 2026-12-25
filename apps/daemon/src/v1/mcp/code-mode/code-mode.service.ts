import { createHash, randomUUID } from 'node:crypto';
import { realpath } from 'node:fs/promises';

import { Injectable, Logger, Optional } from '@nestjs/common';

import type {
  ApprovalOption,
  ScriptHook,
  ScriptHookedAction,
  ScriptPermissionRule,
  ScriptPermissionRules,
} from '../../agents/adapters/adapter.types';
import { claudeMcpOutputLimitChars } from '../../agents/adapters/claude/claude.const';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import { ApprovalRegistry } from '../../agents/services/approval-registry';
import { ChatGrants } from '../../agents/services/chat-grants';
import type { CodeModeCallerPolicy } from '../../agents/services/code-mode.broker';
import {
  CodeModeBroker,
  type CodeModeSink,
} from '../../agents/services/code-mode.broker';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { RunNamedPathsService } from '../../agents/services/run-named-paths.service';
import { currentRunOwner } from '../../agents/services/run-process-attribution.service';
import { RunScripts } from '../../agents/services/run-scripts.registry';
import { ScriptWaits } from '../../agents/services/script-waits.registry';
import {
  carriesBrowserCookies,
  maskBrowserCookies,
} from '../../agents/utils/host-browser';
import { hostEndpointPath } from '../../agents/utils/host-endpoint';
import { HOST_MCP_SERVER_NAME } from '../../agents/utils/host-question';
import { hostToolCallNames } from '../../agents/utils/host-tool';
import {
  handBackText,
  lateRefusalText,
  lateResultText,
  scriptCallName,
} from '../../agents/utils/late-script-result';
import { mcpGrantOptions } from '../../agents/utils/mcp-gateway';
import { scriptReadRoots } from '../../agents/utils/read-roots';
import { runTagEnv } from '../../agents/utils/run-process-scan';
import {
  commandGrantOptions,
  decideScriptAction,
  editGrantOptions,
  readDenied,
  type ScriptAction,
  type ScriptHookVerdict,
  type ScriptVerdict,
} from '../../agents/utils/script-action-policy';
import { runScriptHooks } from '../../agents/utils/script-hooks';
import { scriptRowId } from '../../agents/utils/script-row-id';
import { toolCallHandBackMs } from '../../agents/utils/tool-call-hand-back';
import { unanswerablePayload } from '../../agents/utils/unanswerable';
import {
  createTurnSemaphore,
  type TurnSemaphore,
} from '../../teams/utils/turn-semaphore';
import type {
  McpCallContext,
  McpTool,
  McpToolImage,
  McpToolResult,
} from '../mcp.types';
import { ToolFailureFlagsService } from '../services/tool-failure-flags.service';
import { serveToolCall } from '../utils/serve-tool-call';
import {
  READ_ANALYZED_VALUE,
  READ_ANALYZED_VALUE_DESCRIBE,
  readAnalyzedValueSetup,
} from './analyzed-value';
import {
  type ApiFunction,
  describeFunction,
  offeredFunctions,
} from './api-catalog';
import { FilesCapability } from './files/files.capability';
import { standingScratchpad } from './files/scratchpad';
import { McpCapability } from './mcp/mcp.capability';
import {
  describeCapabilityFunction,
  type PreparedScriptCall,
  type ScriptCallOutcome,
  type ScriptCallScope,
  type ScriptCapability,
  type ScriptCapabilityCaller,
  ScriptCapabilityError,
  type ScriptCapabilityView,
} from './script-capability';
import { ScriptLog } from './script-log';
import { readScriptResult } from './script-result';
import {
  SCRIPT_LIMITS,
  type ScriptCallAnswer,
  type ScriptError,
  type ScriptNamespace,
  ScriptSandbox,
} from './script-sandbox';
import { ShellCapability } from './shell/shell.capability';

const GENIRO_NAMESPACE = 'geniro';

/** How much of a call's input the agent is shown when told which call settled. */
const CALL_LABEL_INPUT_CHARS = 200;

/** How much of a call's result, and how many calls, a handed-back script's reminder of what already ran shows. */
const RAN_RESULT_CHARS = 300;
const RAN_CALLS_SHOWN = 20;

/**
 * One call a script started that may have changed something — every `geniro`
 * call, and each acting call beside it — as the agent is told of it once the
 * script failed. `failed`: the far end refused it, or it never went out.
 * `unknown`: it went out and had not answered when the script stopped, it
 * failed inside geniro, or it ran and nothing says how it ended, so it may or
 * may not have taken effect.
 */
export interface StartedCall {
  call: string;
  state: ScriptCallOutcome | 'refused';
  /** The start of its answer, which names what it saved or why it failed; absent while unanswered. */
  answer?: string;
  /** How many equal calls came to this, when more than one. */
  times?: number;
}

/**
 * One of those calls as it stands: the `started` list and the call's own row
 * are both read from it.
 */
interface TrackedCall {
  call: string;
  /** {@link digestOf} the whole call, which `call` shows cut. */
  whole: string;
  /** Set as the call goes out: from then on, ending without an answer may still have taken effect. */
  sent: boolean;
  /** How it ended; null while it runs. A call settled before it went out never does. */
  settled: {
    state: StartedCall['state'];
    answer: string;
    /** {@link digestOf} the whole answer, which `answer` shows cut. */
    whole: string;
    /** The note its answer opened with, and the start of what followed it. */
    note?: { text: string; rest: string };
  } | null;
}

/** Said with every refused name while the caller's CLI works by itself. */
const BETWEEN_TURNS_NOTE =
  "No turn is running: background work ended and your CLI went on by itself, not on a message. A tool your last turn had is back on your next turn, which the user's next message starts. Say what you need it for and publish a button with publish_action whose press sends you that message, then end your turn";

/** What a call is answered with when the script stopped before it went out. */
const NOT_SENT = 'not sent: the script stopped before this call went out';

/** A script reads many files at once; their hooks are processes of the user's Mac. */
const READ_HOOKS_AT_ONCE = 8;

/** What serving one `geniro` call came to; `ran` is false for one refused or never made. */
interface ServedCall {
  result: McpToolResult | null;
  text: string;
  ran: boolean;
  state: StartedCall['state'];
}

/** The calls a failed script had started, in the order it started them. */
export interface StartedCalls {
  note: string;
  calls: StartedCall[];
  /** How many more started after the last one listed. */
  notShown?: number;
}

/** What `execute` answers, serialized as its text. */
export interface ExecuteAnswer {
  result?: unknown;
  logs: string[];
  calls: number;
  /** The names `geniro.describe` read, unique, in the order first read; absent when it read none. */
  described?: string[];
  error?: ScriptError;
  waiting?: { tool: string; card: string | null };
  /** What the script's acting calls did; absent when it made none. */
  effects?: ScriptEffects;
  /** On a script that failed, what each call it started came to; absent otherwise or when it started none. */
  started?: StartedCalls;
}

/** Said with a script ended as its pause did, its turn being over. */
const TURN_ENDED_NOTE =
  "the script's turn ended while it slept, so nothing after that pause ran; run what is still needed in a new script";

const STARTED_CALLS_NOTE =
  'These calls started before the script failed. A done call took effect: do not make it again. Fix and repeat only the failed or refused ones, and check whether an unknown one took effect before making it again.';

/**
 * What a script's calls beside `geniro` changed or were refused, so a script
 * that stopped midway tells the agent what already happened.
 */
export interface ScriptEffects {
  /** Real paths of the files its `fs.edit` and `fs.write` changed, in order. */
  filesChanged: string[];
  /** `sh.run` commands that ran. */
  commands: number;
  /** `mcp` tool calls that ran. */
  mcpCalls: number;
  /** Acting calls refused — by the policy or the user — as the script wrote them. */
  refused: string[];
  /**
   * Each command server the script's calls reached, with the connection that
   * served its last call, marked when a call found it started again since
   * this agent's previous call to it.
   */
  mcpSessions?: McpSessionEffect[];
}

export interface McpSessionEffect {
  server: string;
  generation: number;
  sessionChanged?: true;
  warning?: string;
}

/** Told with a command server found started again: what it held is gone. */
export const MCP_SESSION_CHANGED_WARNING =
  'Previous page and refs may be gone. Inspect current state before resuming; do not replay actions';

/** One call the script made that has not settled yet. */
interface PendingCall {
  tool: string;
  /** The call as the agent wrote it, its arguments included: `sh.run("ls")`, `geniro.show_chart({…})`. */
  call: string;
  card: string | null;
  /** Resolves with what the agent is told once the call settles after `execute` answered; null when the answer is a message of its own. */
  settled: Promise<string | null>;
}

/** A call that has not gone out, and what keeps it from ever doing so. */
interface UnsentCall {
  /** As the agent wrote it. */
  call: string;
  drop: AbortController;
}

/** One `execute` call in flight: what its inner calls share. */
interface ScriptCall {
  context: McpCallContext;
  sink: CodeModeSink;
  functions: ReadonlyMap<string, ApiFunction>;
  /** The namespaces beside `geniro` this script got, by name, as this script sees them. */
  capabilities: ReadonlyMap<string, ScriptCapabilityView>;
  /** What every capability call of this script shares: its folders, its stop, its read budget. */
  scope: ScriptCallScope;
  /** The longest result a capability call's row keeps — the CLI's own answer limit. */
  rowLimit: number;
  serverName: string;
  rowPrefix: string;
  parentCallId: string | null;
  /** The agent's one line on what the script is for, put on every card its calls raise. */
  purpose: string | null;
  /** Trips the inner calls: the agent cancelled `execute`, or its request went away, before it answered. */
  innerStop: AbortController;
  pending: Map<number, PendingCall>;
  /**
   * The calls of a namespace that {@link ScriptCapabilityView.sendsLater} and
   * are not out yet, by index: here from the moment the script made them, but
   * for one the user is being asked about.
   */
  unsent: Map<number, UnsentCall>;
  /** The calls the hand-back kept from going out, as the agent wrote them. */
  neverSent: string[];
  images: McpToolImage[];
  log: ScriptLog;
  calls: number;
  /** The functions `<namespace>.describe` read, in the order first read: a `geniro` one by its bare name. */
  described: Set<string>;
  /** Set once `execute` answered while calls were still pending. */
  handedBack: boolean;
  /** The calls of this script that ran, by index, each as the agent is reminded of it once the script hands back. */
  ran: Map<number, string>;
  /** Every call that may change something, by index. */
  started: Map<number, TrackedCall>;
  /** The error answers of `geniro` calls that ran, each already counted as its own tool's failure. */
  failedAnswers: Set<string>;
  /** The CLI's own permission rules, read once per script on first need (null: it keeps none). */
  rules: () => Promise<ScriptPermissionRules | null>;
  /** The hooks the CLI runs before its tool for an action, read once per script and action on first need. */
  hooks: (action: ScriptHookedAction) => Promise<ScriptHook[]>;
  /** How many of the script's reads may have their hooks running at once. */
  readHooks: TurnSemaphore;
  effects: ScriptEffects;
  /** Stops the script itself; the calls it made go on unless `innerStop` trips. */
  stopScript: AbortController;
  /** Lets the run's archive or delete go of this script once nothing of it runs. */
  leave: () => void;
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

/** A namespace call as the agent wrote it, its arguments cut like a `geniro` call's. */
function capabilityCallLabel(label: string, args: readonly unknown[]): string {
  const shown = JSON.stringify(args).slice(1, -1);
  const cut =
    shown.length > CALL_LABEL_INPUT_CHARS
      ? `${shown.slice(0, CALL_LABEL_INPUT_CHARS)}…`
      : shown;
  return `${label}(${cut})`;
}

/** Tells two texts apart that are equal once cut to be shown. */
function digestOf(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** One call that ran, with the start of its result, as the agent is reminded of it. */
function ranLine(call: string, result: string): string {
  return `- ${call} → ${answerStart(result)}`;
}

/**
 * The calls a handed-back script already made, so the agent continuing it
 * does not make them again — a command run twice acts twice; empty when none
 * ran.
 */
function alreadyRanText(script: ScriptCall): string {
  const lines = [...script.ran.values()];
  if (lines.length === 0) {
    return '';
  }
  const shown = lines.slice(0, RAN_CALLS_SHOWN);
  const more =
    lines.length > shown.length
      ? `\n…and ${lines.length - shown.length} more`
      : '';
  return `\nThese calls of the script already ran; do not make them again:\n${shown.join('\n')}${more}`;
}

/** The calls a hand-back kept from going out: nobody makes them unless the agent does. */
function neverSentText({ neverSent }: ScriptCall): string {
  if (neverSent.length === 0) {
    return '';
  }
  const shown = neverSent.slice(0, RAN_CALLS_SHOWN).map((call) => `- ${call}`);
  const more =
    neverSent.length > shown.length
      ? `\n…and ${neverSent.length - shown.length} more`
      : '';
  return `\nThese calls were not sent, since the script stopped before they went out; make them again if they are still needed:\n${shown.join('\n')}${more}`;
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

/** The write budget of one script, spent by its `fs.edit` and `fs.write` calls. */
function writeBudget(): (bytes: number) => void {
  let left = SCRIPT_LIMITS.writeBytes;
  return (bytes) => {
    if (bytes > left) {
      throw new ScriptCapabilityError(
        `this script's fs calls passed their limit of ${SCRIPT_LIMITS.writeBytes / (1024 * 1024)} MB written (writeBytes): change fewer or smaller files per script`,
      );
    }
    left -= bytes;
  };
}

/** Each key's works one after another, in the order they were asked for. */
function oneAtATime(): ScriptCallScope['oneAtATime'] {
  const tails = new Map<string, Promise<unknown>>();
  return <T>(key: string, work: () => Promise<T>): Promise<T> => {
    const done = (tails.get(key) ?? Promise.resolve()).then(() => work());
    tails.set(
      key,
      done.catch(() => undefined),
    );
    return done;
  };
}

/** Count what one call beside `geniro` did: a change it made, a command or tool it ran, or its refusal. */
function noteEffect(
  effects: ScriptEffects,
  prepared: PreparedScriptCall,
  call: string,
  answer: ScriptCallAnswer,
  ran: boolean,
): void {
  const action = prepared.action;
  if (action === undefined || action.class === 'read') {
    return;
  }
  if (!ran) {
    effects.refused.push(call);
    return;
  }
  if (!answer.ok) {
    return;
  }
  switch (action.class) {
    case 'edit':
      return;
    case 'command':
      effects.commands += 1;
      return;
    case 'mcp':
      effects.mcpCalls += 1;
  }
}

/** Settle as failed every call that has not gone out: the script is over, so it never does. */
function abandonUnsent(script: ScriptCall): void {
  for (const tracked of script.started.values()) {
    abandon(tracked);
  }
}

function abandon(tracked: TrackedCall): void {
  if (!tracked.sent && tracked.settled === null) {
    tracked.settled = {
      state: 'failed',
      answer: NOT_SENT,
      whole: digestOf(NOT_SENT),
    };
  }
}

function startedCall(
  { call, sent, settled }: TrackedCall,
  failure: string,
): StartedCall {
  if (settled === null) {
    return { call, state: sent ? 'unknown' : 'failed' };
  }
  const answer =
    settled.whole === failure
      ? (settled.answer.split('\n\n')[0] ?? '')
      : settled.answer;
  return { call, state: settled.state, answer };
}

/**
 * The calls as the agent is told of them: equal ones that came to the same
 * once with their count, and a note several answers opened with only in the
 * first, so the others show what they themselves answered. `failure` is the
 * digest of the script's own error: the call it came from shows only how it
 * starts, since the error gives it whole.
 */
function startedEntries(
  calls: readonly TrackedCall[],
  failure: string,
): StartedCall[] {
  const entries = new Map<string, StartedCall>();
  const notes = new Set<string>();
  for (const tracked of calls) {
    const entry = startedCall(tracked, failure);
    const key = [tracked.whole, entry.state, tracked.settled?.whole].join(' ');
    const known = entries.get(key);
    if (known !== undefined) {
      known.times = (known.times ?? 1) + 1;
      continue;
    }
    const note = tracked.settled?.note;
    if (note !== undefined && notes.has(note.text)) {
      entry.answer = note.rest;
    }
    if (note !== undefined) {
      notes.add(note.text);
    }
    entries.set(key, entry);
  }
  return [...entries.values()];
}

/** What a call's row says beside `isError`, which cannot tell a failure from an unknown end. */
function rowOutcome(state: StartedCall['state']): { outcome?: 'unknown' } {
  // TWIN PARSER: `callStateOf` in apps/ui/src/renderer/chats/script-payload.ts.
  return state === 'unknown' ? { outcome: 'unknown' } : {};
}

/** What a failed script's calls came to, when it started any that may change something. */
function startedOf(
  script: ScriptCall,
  failure: string,
): Pick<ExecuteAnswer, 'started'> {
  if (script.started.size === 0) {
    return {};
  }
  const entries = startedEntries(
    [...script.started.entries()]
      .sort(([a], [b]) => a - b)
      .map(([, tracked]) => tracked),
    digestOf(failure),
  );
  const notShown = entries
    .slice(RAN_CALLS_SHOWN)
    .reduce((count, { times }) => count + (times ?? 1), 0);
  return {
    started: {
      note: STARTED_CALLS_NOTE,
      calls: entries.slice(0, RAN_CALLS_SHOWN),
      ...(notShown > 0 ? { notShown } : {}),
    },
  };
}

/** A call's answer cut as the agent is reminded of it. */
function answerStart(text: string): string {
  return text.length > RAN_RESULT_CHARS
    ? `${text.slice(0, RAN_RESULT_CHARS)}…`
    : text;
}

/** The effects of a script, when it made any acting call. */
function effectsOf(script: ScriptCall): Pick<ExecuteAnswer, 'effects'> {
  const { filesChanged, commands, mcpCalls, refused, mcpSessions } =
    script.effects;
  return filesChanged.length +
    commands +
    mcpCalls +
    refused.length +
    (mcpSessions?.length ?? 0) ===
    0
    ? {}
    : { effects: { ...script.effects } };
}

/** The read budget of one script, spent by every capability call it makes. */
function readBudget(): (bytes: number) => void {
  let left = SCRIPT_LIMITS.readBytes;
  return (bytes) => {
    if (bytes > left) {
      throw new ScriptCapabilityError(
        `this script's fs calls passed their limit of ${SCRIPT_LIMITS.readBytes / (1024 * 1024)} MB read (readBytes): read less per script — use offset and limit, or narrow the search`,
      );
    }
    left -= bytes;
  };
}

/**
 * Code mode: one `execute` call runs the agent's script, and every
 * `geniro.<tool>(input)` it makes goes through the same pipeline as a call
 * the CLI sends itself (`serveToolCall`), under the run's own approval rule
 * for that tool, and writes the same transcript rows — tagged with the
 * `execute` call they belong to (`parentCallId`). A namespace beside
 * `geniro` (`ScriptCapability`) is served by the daemon itself, its rows
 * shaped like the CLI's own tool for the same action.
 */
@Injectable()
export class CodeModeService {
  private readonly logger = new Logger(CodeModeService.name);
  private readonly capabilities: readonly ScriptCapability[];

  constructor(
    private readonly sandbox: ScriptSandbox,
    private readonly sinks: CodeModeBroker,
    private readonly approvals: ApprovalRegistry,
    private readonly toolFailures: ToolFailureFlagsService,
    private readonly bus: AgentEventBus,
    private readonly namedPaths: RunNamedPathsService,
    files: FilesCapability,
    mcp: McpCapability,
    shell: ShellCapability,
    private readonly processes: ProcessRegistry,
    @Optional() private readonly grants?: ChatGrants,
    @Optional() private readonly scriptWaits?: ScriptWaits,
    @Optional() private readonly runScripts?: RunScripts,
  ) {
    this.capabilities = [files, mcp, shell];
  }

  /** The namespaces beside `geniro` a script started now gets. */
  offeredCapabilities(caller?: ScriptCapabilityCaller): ScriptCapability[] {
    return this.capabilities.filter((capability) => capability.offered(caller));
  }

  /** Each offered namespace as one script sees it. */
  private scriptCapabilities(
    caller: ScriptCapabilityCaller,
  ): Map<string, ScriptCapabilityView> {
    const views = new Map<string, ScriptCapabilityView>();
    for (const capability of this.offeredCapabilities(caller)) {
      const view =
        capability.forScript === undefined
          ? { functions: capability.functions }
          : capability.forScript(caller);
      if (view !== null) {
        views.set(capability.namespace, view);
      }
    }
    return views;
  }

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
    // Half the answer at most, so the result and the error still fit beside them.
    const log = new ScriptLog(Math.floor(limit / 2));
    const parentCallId = sink.openExecuteCall(context.caller, code);
    const turn = sink.turnOf(context.caller);
    const innerStop = new AbortController();
    let roots: Promise<string[]> | null = null;
    let rules: Promise<ScriptPermissionRules | null> | null = null;
    const hooks = new Map<ScriptHookedAction, Promise<ScriptHook[]>>();
    const readRules = (): Promise<ScriptPermissionRules | null> =>
      (rules ??= cliRulesOf(sink.policy(context.caller)));
    const effects: ScriptEffects = {
      filesChanged: [],
      commands: 0,
      mcpCalls: 0,
      refused: [],
    };
    const stopScript = new AbortController();
    const leave =
      this.runScripts?.hold(context.runId, () => {
        innerStop.abort();
        stopScript.abort();
      }) ?? (() => undefined);
    const script: ScriptCall = {
      context,
      sink,
      functions: offeredFunctions(tools, context),
      capabilities: this.scriptCapabilities({
        runId: context.runId,
        memberId: context.memberId,
      }),
      scope: {
        roots: () =>
          (roots ??= scriptReadRoots(
            sink.folder(context.caller),
            async (candidates) =>
              (
                await this.namedPaths.named(
                  context.runId,
                  candidates,
                  'outside-scripts',
                )
              ).named,
          )),
        scratchpad: () => standingScratchpad(sink.scratchpad(context.caller)),
        signal: innerStop.signal,
        charge: readBudget(),
        runId: context.runId,
        memberId: context.memberId,
        readDenied: async () => {
          const read = await readRules().catch(() => null);
          return (path) => readDenied(read, path);
        },
        chargeWrite: writeBudget(),
        changed: (path) => {
          if (!effects.filesChanged.includes(path)) {
            effects.filesChanged.push(path);
          }
        },
        mcpSession: (server, { generation, changed }) => {
          const sessions = (effects.mcpSessions ??= []);
          const known = sessions.find((one) => one.server === server);
          const effect = known ?? { server, generation };
          effect.generation = generation;
          if (changed) {
            effect.sessionChanged = true;
            effect.warning = MCP_SESSION_CHANGED_WARNING;
          }
          if (known === undefined) {
            sessions.push(effect);
          }
        },
        oneAtATime: oneAtATime(),
      },
      rowLimit: limit,
      serverName: HOST_MCP_SERVER_NAME,
      rowPrefix: parentCallId ?? randomUUID(),
      parentCallId,
      purpose,
      innerStop,
      pending: new Map(),
      unsent: new Map(),
      neverSent: [],
      images: [],
      log,
      calls: 0,
      described: new Set(),
      handedBack: false,
      ran: new Map(),
      started: new Map(),
      failedAnswers: new Set(),
      rules: readRules,
      hooks: (action) => {
        const { adapter, place } = sink.policy(context.caller);
        const read =
          hooks.get(action) ??
          (place === null
            ? Promise.resolve([])
            : adapter.readScriptHooks(place, action));
        hooks.set(action, read);
        return read;
      },
      readHooks: createTurnSemaphore(READ_HOOKS_AT_ONCE),
      effects,
      stopScript,
      leave,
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
      const answerBy =
        deadlineMs === null
          ? null
          : Date.now() + toolCallHandBackMs(deadlineMs);
      if (deadlineMs !== null) {
        handBack = setTimeout(() => {
          script.deadlinePassed = true;
          if (script.pending.size > 0) {
            this.handBackNow(script);
          }
        }, toolCallHandBackMs(deadlineMs));
      }
      try {
        const outcome = await this.sandbox.run({
          code,
          namespaces: namespacesOf(script),
          limits: SCRIPT_LIMITS,
          onCall: (namespace, name, args) =>
            namespace === GENIRO_NAMESPACE
              ? this.innerCall(script, name, args[0])
              : this.capabilityCall(script, namespace, name, args),
          onLog: (level, text) => log.write(level, text),
          onDescribe: (namespace, name) => {
            script.described.add(
              namespace === GENIRO_NAMESPACE ? name : `${namespace}.${name}`,
            );
          },
          signal: stop.signal,
          answerBy,
          onWake: () => {
            if (
              turn === null ||
              sink.turnOf(context.caller) === turn ||
              // Not a call of the turn itself: a sub-agent works on after it.
              (parentCallId === null &&
                sink.openExecuteCall(context.caller, code) === null)
            ) {
              return null;
            }
            // What is still out was handed on: its result reaches the agent.
            if (script.pending.size > 0) {
              this.handBackNow(script);
            }
            return TURN_ENDED_NOTE;
          },
        });
        if (script.handedBack) {
          return this.handBack(script);
        }
        if (!outcome.ok) {
          // A namespace call made just before the failure may still be reading
          // the chat's folders, and has not filed itself yet.
          await roots?.catch(() => undefined);
          abandonUnsent(script);
        }
        return outcome.ok
          ? {
              result: outcome.value,
              logs: log.lines(),
              calls: script.calls,
              ...describedOf(script),
              ...effectsOf(script),
            }
          : {
              logs: log.lines(),
              calls: script.calls,
              error: outcome.error,
              ...describedOf(script),
              ...effectsOf(script),
              ...startedOf(script, outcome.error.message),
            };
      } finally {
        if (handBack !== null) {
          clearTimeout(handBack);
        }
        // A call the script started and never awaited must not run on after
        // the agent was told the script is over: its card closes, its wait ends.
        if (!script.handedBack) {
          script.innerStop.abort();
          script.leave();
        }
        cancelled.removeEventListener('abort', stopAll);
        context.gone?.removeEventListener('abort', stopAll);
      }
    });
    for (const view of script.capabilities.values()) {
      answer.logs.push(...(view.closingLines?.() ?? []));
    }
    const failedInCall =
      answer.error?.kind === 'tool' &&
      script.failedAnswers.has(answer.error.message);
    return this.answer(answer, script.images, limit, failedInCall);
  }

  /**
   * Stop the script while calls of it are out. One that has not gone out by now
   * never does, and the agent is told to make it itself — but for one the user
   * is being asked about, which goes out once they allow it.
   */
  private handBackNow(script: ScriptCall): void {
    for (const [index, { call, drop }] of script.unsent) {
      const tracked = script.started.get(index);
      if (tracked !== undefined) {
        abandon(tracked);
      }
      script.neverSent.push(call);
      script.pending.delete(index);
      drop.abort();
    }
    script.handedBack = true;
    script.stopScript.abort();
  }

  /**
   * `execute` answers while calls are still pending: each goes on, and the
   * agent is told its outcome as its next message once it settles, unless the
   * outcome is a message of its own.
   */
  private handBack(script: ScriptCall): ExecuteAnswer {
    const waiting = [...script.pending.values()];
    const first = waiting[0];
    for (const call of waiting) {
      const tail =
        call === first
          ? 'The script stopped at this call: nothing it had after it ran. Do not make this call again.'
          : 'Do not make this call again.';
      const waited =
        this.scriptWaits?.begin(script.context.runId, call.tool) ??
        (() => undefined);
      void call.settled
        .then((text) =>
          text === null
            ? undefined
            : script.sink
                .deliverLater(
                  script.context.caller,
                  `${text}\n${tail}${alreadyRanText(script)}`,
                  call.tool,
                )
                .catch((err: unknown) =>
                  this.logger.error(
                    `run ${script.context.runId}: the result of ${scriptCallName(call.tool)} could not be handed to the agent: ${err instanceof Error ? err.message : String(err)}`,
                  ),
                ),
        )
        .finally(waited);
    }
    void Promise.allSettled(waiting.map((call) => call.settled)).then(
      script.leave,
    );
    if (first === undefined) {
      return {
        logs: script.log.lines(),
        calls: script.calls,
        error: {
          kind: 'timeout',
          message: `the script was stopped, since it ran as long as one call of yours may last${neverSentText(script)}${alreadyRanText(script)}`,
        },
        ...describedOf(script),
        ...effectsOf(script),
      };
    }
    return {
      logs: script.log.lines(),
      calls: script.calls,
      error: {
        kind: 'waiting',
        message: `${handBackText({
          waitingFor:
            first.card === null
              ? `${first.call} to finish`
              : `the user's decision on ${first.call}`,
          call: first.call,
          joins: script.sink.lateResultJoinsTurn(script.context.caller),
        })}${neverSentText(script)}${alreadyRanText(script)}`,
      },
      waiting: { tool: first.tool, card: first.card },
      ...describedOf(script),
      ...effectsOf(script),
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
    const rowId = scriptRowId(script.rowPrefix, index);
    const mcpName = hostToolCallNames(script.serverName, name)[0] ?? name;
    const shown = carriesBrowserCookies(name) ? maskBrowserCookies(args) : args;
    const tag =
      script.parentCallId === null ? {} : { parentCallId: script.parentCallId };
    const caller = script.context.caller;
    const label = callLabel(name, shown);
    const tracked: TrackedCall = {
      call: label,
      whole: digestOf(JSON.stringify([name, args])),
      sent: false,
      settled: null,
    };
    script.started.set(index, tracked);
    await script.sink.persist(caller, 'tool_call', null, {
      id: rowId,
      name: mcpName,
      input: shown,
      ...tag,
    });
    const pending: PendingCall = {
      tool: name,
      call: label,
      card: null,
      settled: Promise.resolve(''),
    };
    const run = this.decideAndServe(script, fn, {
      index,
      rowId,
      name,
      mcpName,
      args,
      pending,
      tracked,
    });
    pending.settled = run.then(({ text, ran, result }) => {
      if (ran) {
        script.ran.set(index, ranLine(label, text));
      }
      if (result?.answerFollows === true || result?.endedByStop === true) {
        return null;
      }
      return ran ? lateResultText(label, text) : lateRefusalText(label, text);
    });
    script.pending.set(index, pending);
    if (script.deadlinePassed && !script.handedBack) {
      this.handBackNow(script);
    }
    try {
      const { result, text, ran, state } = await run;
      const read =
        ran && result?.isError !== true
          ? readScriptResult(text, result?.noteThenJson)
          : null;
      const note = read?.note ?? null;
      tracked.settled = {
        state,
        answer: answerStart(text),
        whole: digestOf(text),
        ...(note === null
          ? {}
          : {
              note: {
                text: note,
                rest: answerStart(
                  text.slice(text.indexOf(note) + note.length).trimStart(),
                ),
              },
            }),
      };
      // It changed nothing, so it is no call a failed script has to weigh.
      if (result?.expected === true) {
        script.started.delete(index);
      }
      if (ran && (result?.isError === true || result?.failure !== undefined)) {
        script.failedAnswers.add(text);
      }
      await script.sink
        .persist(caller, 'tool_result', null, {
          id: rowId,
          name: mcpName,
          result: text,
          isError: result?.isError ?? !ran,
          ...rowOutcome(state),
          ...tag,
        })
        .catch((err: unknown) =>
          this.logger.error(
            `run ${script.context.runId}: the result row of geniro.${name} could not be written: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
      if (!ran) {
        const kind = state === 'refused' ? 'denied' : 'tool';
        return { ok: false, error: { kind, message: text, callId: rowId } };
      }
      if (result !== null && result.images !== undefined) {
        script.images.push(...result.images);
      }
      if (result !== null && result.isError) {
        return {
          ok: false,
          error: { kind: 'tool', message: text, callId: rowId },
        };
      }
      if (note !== null) {
        script.log.note(`geniro.${name}: ${note}`);
      }
      return { ok: true, value: read?.value };
    } finally {
      script.pending.delete(index);
    }
  }

  /**
   * One call of a namespace beside `geniro`, its rows written as the CLI's
   * own tool for the same action. A call that only reads raises no card in any
   * mode; one that acts (`PreparedScriptCall.approval`, an MCP server's tool)
   * is held to the run's rule for its tool name, as a `geniro` call is.
   * Arguments it cannot use are refused before any row is written, as a typo is.
   */
  private async capabilityCall(
    script: ScriptCall,
    namespace: string,
    name: string,
    args: readonly unknown[],
  ): Promise<ScriptCallAnswer> {
    const label = `${namespace}.${name}`;
    const view = script.capabilities.get(namespace);
    const fn = view?.functions.get(name);
    if (fn === undefined) {
      return {
        ok: false,
        error: {
          kind: 'tool',
          message: `${label} is not offered to this agent`,
        },
      };
    }
    const index = ++script.calls;
    const call = capabilityCallLabel(label, args);
    const unsent: UnsentCall | null =
      view?.sendsLater === true ? { call, drop: new AbortController() } : null;
    if (unsent !== null) {
      script.unsent.set(index, unsent);
    }
    let prepared: PreparedScriptCall;
    try {
      const [folder] = await script.scope.roots();
      if (folder === undefined) {
        throw new ScriptCapabilityError(
          'this chat has no folder a script may read',
        );
      }
      prepared = fn.prepare(args, folder);
    } catch (err) {
      script.unsent.delete(index);
      return {
        ok: false,
        error: { kind: 'tool', message: this.failureText(script, label, err) },
      };
    }
    const rowId = scriptRowId(script.rowPrefix, index);
    const tag =
      script.parentCallId === null ? {} : { parentCallId: script.parentCallId };
    const caller = script.context.caller;
    const tracked: TrackedCall | null =
      prepared.action !== undefined && prepared.action.class !== 'read'
        ? {
            call,
            whole: digestOf(JSON.stringify([label, args])),
            sent: false,
            settled: null,
          }
        : null;
    const acts = tracked !== null;
    if (tracked !== null) {
      script.started.set(index, tracked);
    }
    await script.sink.persist(caller, 'tool_call', null, {
      id: rowId,
      name: prepared.row.name,
      input: prepared.row.input,
      ...tag,
    });
    const pending: PendingCall = {
      tool: label,
      call,
      card: null,
      settled: Promise.resolve(null),
    };
    const outcome = this.holdAndRun(script, index, label, prepared, {
      pending,
      tracked,
      unsent,
    }).finally(() => script.unsent.delete(index));
    pending.settled = outcome.then(({ answer, text, state }) => {
      if (state !== 'refused' && tracked?.sent === true) {
        script.ran.set(index, ranLine(call, text));
      }
      return answer.ok
        ? lateResultText(call, capAnswer(text, script.rowLimit))
        : lateRefusalText(call, text);
    });
    if (acts) {
      script.pending.set(index, pending);
      if (script.deadlinePassed && !script.handedBack) {
        this.handBackNow(script);
      }
    }
    try {
      const { answer, text, state } = await outcome;
      noteEffect(script.effects, prepared, call, answer, state !== 'refused');
      if (tracked !== null) {
        tracked.settled = {
          state,
          answer: answerStart(text),
          whole: digestOf(text),
        };
      }
      await script.sink
        .persist(caller, 'tool_result', null, {
          id: rowId,
          name: prepared.row.name,
          result: capAnswer(text, script.rowLimit),
          isError: !answer.ok,
          ...(acts ? rowOutcome(state) : {}),
          ...tag,
        })
        .catch((err: unknown) =>
          this.logger.error(
            `run ${script.context.runId}: the result row of ${label} could not be written: ${err instanceof Error ? err.message : String(err)}`,
          ),
        );
      return answer;
    } finally {
      script.pending.delete(index);
    }
  }

  /** Hold an acting call to the run's rule — a card when it asks — then run it. Never rejects. */
  private async holdAndRun(
    script: ScriptCall,
    index: number,
    label: string,
    prepared: PreparedScriptCall,
    {
      pending,
      tracked,
      unsent,
    }: {
      pending: PendingCall;
      tracked: TrackedCall | null;
      unsent: UnsentCall | null;
    },
  ): Promise<{
    answer: ScriptCallAnswer;
    text: string;
    state: StartedCall['state'];
  }> {
    const notSent = {
      answer: {
        ok: false,
        error: { kind: 'tool', message: NOT_SENT },
      } satisfies ScriptCallAnswer,
      text: NOT_SENT,
      state: 'failed' as const,
    };
    // Dropped or settled before it went out: the script stopped, and it never may.
    const stopped = (): boolean =>
      unsent?.drop.signal.aborted === true ||
      (tracked !== null && tracked.settled !== null);
    if (prepared.unavailable !== undefined) {
      const text = prepared.unavailable;
      return {
        answer: { ok: false, error: { kind: 'tool', message: text } },
        text,
        state: 'failed',
      };
    }
    let action = prepared.action;
    if (action !== undefined && prepared.land !== undefined) {
      try {
        action = await prepared.land(script.scope);
      } catch (err) {
        const text = this.failureText(script, label, err);
        return {
          answer: { ok: false, error: { kind: 'tool', message: text } },
          text,
          state: 'refused',
        };
      }
    }
    if (action !== undefined) {
      const verdict = await this.judge(
        script,
        scriptRowId(script.rowPrefix, index),
        action,
        prepared.row.input,
      );
      if (stopped()) {
        return notSent;
      }
      if (verdict.kind === 'card') {
        script.unsent.delete(index);
      }
      const allowed =
        verdict.kind === 'card'
          ? await this.ask(script, {
              index,
              toolName: prepared.row.name,
              args: cardInputOf(action, prepared.row.input),
              pending,
              options: grantOptionsOf(action),
              action,
            }).catch(() => false)
          : verdict.kind === 'allow';
      if (allowed === null || stopped()) {
        return notSent;
      }
      if (!allowed) {
        const text =
          verdict.kind === 'deny' ? verdict.reason : `the user denied ${label}`;
        return {
          answer: { ok: false, error: { kind: 'denied', message: text } },
          text,
          state: 'refused',
        };
      }
    }
    if (stopped()) {
      return notSent;
    }
    // Allowed by the user while the script still runs: it stops with it again.
    if (unsent !== null && !script.handedBack) {
      script.unsent.set(index, unsent);
    }
    const sent = (): void => {
      script.unsent.delete(index);
      if (tracked !== null) {
        tracked.sent = true;
      }
    };
    if (unsent === null) {
      sent();
    }
    try {
      const value = await prepared.run(
        unsent === null
          ? script.scope
          : {
              ...script.scope,
              signal: AbortSignal.any([
                script.scope.signal,
                unsent.drop.signal,
              ]),
            },
        sent,
      );
      return {
        answer: { ok: true, value },
        text: JSON.stringify(value) ?? 'null',
        state: prepared.outcomeOf?.(value) ?? 'done',
      };
    } catch (err) {
      // Stopped while still getting ready to send: it ends as the list said.
      if (tracked?.sent === false && stopped()) {
        return notSent;
      }
      const text = this.failureText(script, label, err);
      return {
        answer: { ok: false, error: { kind: 'tool', message: text } },
        text,
        state: err instanceof ScriptCapabilityError ? err.outcome : 'unknown',
      };
    }
  }

  /**
   * Hold one call beside `geniro` to the run's approval mode, the CLI's own
   * permission rules and hooks, and this chat's grants (`decideScriptAction`).
   * Rules or hooks that cannot be read refuse the call, but for a listing or a
   * search, which goes ahead without rules and runs no hook.
   */
  private async judge(
    script: ScriptCall,
    rowId: string,
    action: ScriptAction,
    toolInput: Record<string, unknown>,
  ): Promise<ScriptVerdict> {
    const { context, sink } = script;
    const policy = sink.policy(context.caller);
    let rules: ScriptPermissionRules | null;
    try {
      rules = await script.rules();
    } catch (err) {
      if (action.class !== 'read' || action.file !== undefined) {
        return { kind: 'deny', reason: unreadableRulesText(err) };
      }
      rules = null;
    }
    const decide = (hook: ScriptHookVerdict): ScriptVerdict =>
      decideScriptAction({
        action,
        mode: policy.mode,
        readOnly: policy.readOnly,
        shellRefusal: policy.adapter.scriptShellRefusal(policy.mode),
        rules,
        hook,
        granted: this.granted(context.runId, action),
        hostDecision:
          action.class === 'mcp'
            ? sink.decide(context.caller, action.toolName, {})
            : null,
      });
    const unhooked = decide(null);
    const hooked = hookedOf(action, toolInput);
    if (hooked === null || unhooked.kind === 'deny') {
      return unhooked;
    }
    let hooks: ScriptHook[];
    try {
      hooks = await script.hooks(hooked.action);
    } catch (err) {
      return {
        kind: 'deny',
        reason: `your CLI's hooks could not be read, so ${hooked.subject} was refused: ${errorText(err)}`,
      };
    }
    if (hooks.length === 0) {
      return unhooked;
    }
    const slot =
      action.class === 'read'
        ? await script.readHooks.acquire(script.innerStop.signal)
        : null;
    try {
      let verdict: ScriptHookVerdict = null;
      for (const toolInput of hooked.inputs) {
        const said = await runScriptHooks(hooks, {
          toolInput,
          decides: hooked.decides,
          subject: hooked.subject,
          cwd: hooked.cwd,
          mode: policy.mode,
          callId: rowId,
          env: runTagEnv(context.runId, currentRunOwner()),
          processes: this.processes,
          signal: script.innerStop.signal,
        });
        verdict = said ?? verdict;
        if (said?.kind === 'deny') {
          break;
        }
      }
      return decide(verdict);
    } finally {
      slot?.release();
    }
  }

  /** Whether this chat already allowed this class of call here. */
  private granted(runId: string, action: ScriptAction): boolean {
    switch (action.class) {
      case 'command':
        return this.grants?.allowsCommand(runId, action.command) ?? false;
      case 'mcp':
        return this.grants?.allows(runId, action.toolName) ?? false;
      case 'edit':
        return this.grants?.allowsEdit(runId, action) ?? false;
      case 'read':
        return false;
    }
  }

  /** What the script is told of a capability call that failed: a refusal as it is, anything else as a failure inside Geniro. */
  private failureText(script: ScriptCall, label: string, err: unknown): string {
    if (err instanceof ScriptCapabilityError) {
      return err.message;
    }
    this.logger.error(
      `run ${script.context.runId}: ${label} failed inside a script: ${err instanceof Error ? err.message : String(err)}`,
    );
    return `${label} failed inside Geniro`;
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
      /** The id of the call's own `tool_call` row. */
      rowId: string;
      name: string;
      mcpName: string;
      args: Record<string, unknown>;
      pending: PendingCall;
      tracked: TrackedCall;
    },
  ): Promise<ServedCall> {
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
        state: call.tracked.sent ? 'unknown' : 'failed',
      };
    }
  }

  private async holdAndServe(
    script: ScriptCall,
    fn: ApiFunction,
    call: {
      index: number;
      /** The id of the call's own `tool_call` row. */
      rowId: string;
      name: string;
      mcpName: string;
      args: Record<string, unknown>;
      pending: PendingCall;
      tracked: TrackedCall;
    },
  ): Promise<ServedCall> {
    const { context, sink } = script;
    const { index, rowId, name, mcpName, args, tracked } = call;
    const notSent: ServedCall = {
      result: null,
      text: NOT_SENT,
      ran: false,
      state: 'failed',
    };
    // The user's stop trips both signals; a script that ended trips only the first.
    const stopped = (): boolean =>
      tracked.settled !== null ||
      (script.innerStop.signal.aborted && script.stopScript.signal.aborted);
    if (stopped()) {
      return notSent;
    }
    const decision = sink.decide(context.caller, mcpName, args);
    const allowed =
      decision === null
        ? await this.ask(script, {
            index,
            toolName: mcpName,
            args,
            pending: call.pending,
            options: mcpGrantOptions(mcpName),
          })
        : decision;
    if (allowed === null || stopped()) {
      return notSent;
    }
    if (!allowed) {
      return {
        result: null,
        text:
          decision === false
            ? `geniro.${name} is not allowed in this chat`
            : `the user denied geniro.${name}`,
        ran: false,
        state: 'refused',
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
      ...(script.parentCallId === null ? {} : { scriptCallId: rowId }),
    };
    tracked.sent = true;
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
    return {
      result,
      text: resultText(result),
      ran: true,
      state:
        result.failure !== undefined
          ? 'unknown'
          : result.isError === true
            ? 'failed'
            : 'done',
    };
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
      toolName,
      args,
      pending,
      options,
      action,
    }: {
      index: number;
      /** What the card is drawn as: a Geniro tool's MCP name, or the native tool a capability call is shaped as. */
      toolName: string;
      args: Record<string, unknown>;
      pending: PendingCall;
      /** Geniro's own "in this chat" answers on the card. */
      options: readonly ApprovalOption[];
      /** The script's call beside `geniro` the card was raised for, which an "in this chat" answer grants by. */
      action?: ScriptAction;
    },
  ): Promise<boolean | null> {
    const { context, sink } = script;
    const cardId = this.approvals.mintCardId(
      scriptRowId(script.rowPrefix, index),
    );
    pending.card = cardId;
    // Null: the script stopped before anyone answered.
    return new Promise<boolean | null>((resolve, reject) => {
      const shown = carriesBrowserCookies(toolName)
        ? maskBrowserCookies(args)
        : args;
      sink
        .persist(context.caller, 'approval_request', null, {
          id: cardId,
          toolName,
          input: shown,
          ...(options.length > 0 ? { options } : {}),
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
                ...unanswerablePayload(dropped, 'withdrawn'),
              })
              .catch(() => {});
            sink.announceAwaiting();
            resolve(null);
          };
          this.approvals.track({
            runId: context.runId,
            memberId: context.memberId,
            requestId: cardId,
            toolName,
            input: args,
            question: false,
            deferred: true,
            get standing(): boolean {
              return script.handedBack;
            },
            respond: (allow, _answer, optionId) => {
              script.innerStop.signal.removeEventListener('abort', onStop);
              if (allow) {
                this.grants?.grant(context.runId, toolName, optionId, action);
              }
              void sink
                .persist(context.caller, 'approval_verdict', null, {
                  id: cardId,
                  allow,
                })
                .catch((err: unknown) =>
                  this.logger.error(
                    `run ${context.runId}: the verdict on ${toolName} could not be written: ${err instanceof Error ? err.message : String(err)}`,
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
          // The script may have stopped while the card was being written.
          if (script.innerStop.signal.aborted) {
            onStop();
          }
        })
        .catch(reject);
    });
  }

  private answer(
    answer: ExecuteAnswer,
    images: McpToolImage[],
    limit: number | null,
    failedInCall = false,
  ): McpToolResult {
    const text = JSON.stringify(answer);
    return {
      content: [
        { type: 'text', text: limit === null ? text : capAnswer(text, limit) },
      ],
      isError: answer.error !== undefined && answer.error.kind !== 'waiting',
      ...(images.length === 0 ? {} : { images }),
      ...(failedInCall ? { failedInCall: true } : {}),
    };
  }
}

/** The script's globals: `geniro`, then each namespace beside it. */
function namespacesOf(script: ScriptCall): ScriptNamespace[] {
  const functions = [...script.functions.keys()];
  const setup = readAnalyzedValueSetup(functions);
  return [
    {
      name: GENIRO_NAMESPACE,
      functions,
      ...(script.sink.betweenTurns(script.context.caller)
        ? { absentNote: BETWEEN_TURNS_NOTE }
        : {}),
      describes: {
        ...Object.fromEntries(
          [...script.functions].map(([name, fn]) => [
            name,
            describeFunction(name, fn),
          ]),
        ),
        ...(setup === undefined
          ? {}
          : { [READ_ANALYZED_VALUE]: READ_ANALYZED_VALUE_DESCRIBE }),
      },
      ...(setup === undefined ? {} : { setup }),
    },
    ...[...script.capabilities].map(([namespace, view]) => ({
      name: namespace,
      functions: [...view.functions.keys()],
      describes: Object.fromEntries(
        [...view.functions].map(([name, fn]) => [
          name,
          describeCapabilityFunction(fn),
        ]),
      ),
      ...(view.setup === undefined ? {} : { setup: view.setup }),
    })),
  ];
}

/** Geniro's own "in this chat" answers for a capability call's card. */
function grantOptionsOf(action: ScriptAction): ApprovalOption[] {
  switch (action.class) {
    case 'command':
      return commandGrantOptions(action.command);
    case 'mcp':
      return mcpGrantOptions(action.toolName);
    case 'edit':
      return editGrantOptions(action);
    case 'read':
      return [];
  }
}

/**
 * The input a script's file-change card shows: the path the change lands on,
 * so the user approves the file that will be written, not a name that leads
 * to it.
 */
function cardInputOf(
  action: ScriptAction,
  input: Record<string, unknown>,
): Record<string, unknown> {
  return action.class === 'edit' ? { ...input, file_path: action.path } : input;
}

/**
 * The CLI's own tool a call is held to the hooks of: the inputs its hooks read
 * in turn, shaped as Claude Code's own tool input (a read through a link has
 * two, the path as written and where it leads); the fields a hook's
 * `updatedInput` may not change; what a refusal calls it and where the hooks
 * run. Null for a call no hook is run for.
 */
function hookedOf(
  action: ScriptAction,
  rowInput: Record<string, unknown>,
): {
  action: ScriptHookedAction;
  inputs: readonly Record<string, unknown>[];
  decides: readonly string[];
  subject: string;
  cwd: string;
} | null {
  switch (action.class) {
    case 'command':
      return {
        action: 'command',
        inputs: [{ command: action.command }],
        decides: ['command'],
        subject: 'the command',
        cwd: action.cwd,
      };
    case 'edit':
      return action.write
        ? {
            action: 'write',
            inputs: [{ file_path: action.path, content: rowInput.content }],
            decides: ['file_path', 'content'],
            subject: 'the write',
            cwd: action.folder,
          }
        : {
            action: 'edit',
            inputs: [
              {
                file_path: action.path,
                old_string: rowInput.old_string,
                new_string: rowInput.new_string,
                replace_all: rowInput.replace_all === true,
              },
            ],
            decides: ['file_path', 'old_string', 'new_string', 'replace_all'],
            subject: 'the edit',
            cwd: action.folder,
          };
    case 'read':
      return action.file === undefined
        ? null
        : {
            action: 'read',
            inputs: [...new Set([action.path, action.file.real])].map(
              (path) => ({ ...rowInput, file_path: path }),
            ),
            decides: ['file_path', 'offset', 'limit'],
            subject: 'the read',
            cwd: action.file.folder,
          };
    case 'mcp':
      return null;
  }
}

/** The CLI's own permission rules for the caller's turn; null when its CLI keeps none Geniro reads. */
async function cliRulesOf(
  policy: CodeModeCallerPolicy,
): Promise<ScriptPermissionRules | null> {
  if (policy.place === null) {
    return null;
  }
  const reading = await policy.adapter.readScriptPermissionRules(policy.place);
  if (!('rules' in reading)) {
    return null;
  }
  const { allow, ask, deny } = reading.rules;
  return {
    allow: await withRealBases(allow),
    ask: await withRealBases(ask),
    deny: await withRealBases(deny),
  };
}

/**
 * Each read rule also under its folder's real path: a script's reads are
 * checked by real path (`/private/tmp` for `/tmp`), which the rule's own
 * folder must reach too.
 */
async function withRealBases(
  rules: readonly ScriptPermissionRule[],
): Promise<ScriptPermissionRule[]> {
  const out: ScriptPermissionRule[] = [];
  for (const rule of rules) {
    out.push(rule);
    if (rule.kind === 'read' || rule.kind === 'edit') {
      const real = await realpath(rule.base).catch(() => rule.base);
      if (real !== rule.base) {
        out.push({ ...rule, base: real });
      }
    }
  }
  return out;
}

function unreadableRulesText(err: unknown): string {
  return `your CLI's permission rules could not be read, so the call was not made: ${errorText(err)}`;
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
