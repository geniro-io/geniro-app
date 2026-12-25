import type {
  CallToolResult,
  Client,
  Tool,
} from '@modelcontextprotocol/client';
import { Injectable } from '@nestjs/common';

import { gatewayServerName } from '../../../agents/utils/mcp-gateway';
import type { McpSessionReading } from '../../../mcp-registry/mcp-registry.types';
import {
  McpGatewayService,
  McpServerUnreachableError,
} from '../../../mcp-registry/services/mcp-gateway.service';
import {
  answeredError,
  askOne,
  RateLimitedError,
} from '../../../mcp-registry/utils/connection-problem';
import {
  callRegistryTool,
  pause,
} from '../../../mcp-registry/utils/mcp-task-call';
import { rateLimitOf } from '../../../mcp-registry/utils/rate-limit';
import { allTools, listedToolName } from '../../utils/gateway-tool-names';
import {
  type PreparedScriptCall,
  quotedList,
  type ScriptCallScope,
  type ScriptCapability,
  type ScriptCapabilityCaller,
  ScriptCapabilityError,
  type ScriptCapabilityFunction,
  type ScriptCapabilityView,
} from '../script-capability';
import { ServerCalls } from './server-calls';
import {
  argumentsRefused,
  toolSignature,
  unknownToolText,
  withSignature,
} from './tool-refusal';

const NAMESPACE = 'mcp';

/** The waits before a read-only call is sent again after a rate limit, one per attempt. */
const RATE_LIMIT_WAITS_MS: readonly number[] = [1_000, 2_000, 4_000];
/** A server naming a longer wait is not waited for: its refusal is the answer. */
const RATE_LIMIT_LONGEST_WAIT_MS = 60_000;
/** The longest a call waits for the server's tools to be read before it goes out without them. */
const LISTING_TIMEOUT_MS = 10_000;

/** What a turn is told of the servers whose CLI copy it runs without, so it does not read the switch-off as a ban. */
function copiesOffSentence(subject: string, plural: boolean): string {
  return `${subject} ${plural ? 'are' : 'is'} switched off on purpose in this chat`;
}

/** `execute`'s paragraph on `mcp`, naming the servers this agent is given. */
function mcpInstructions(
  servers: readonly string[],
  moved: readonly string[] = [],
): string {
  const movedNote =
    moved.length === 0
      ? ''
      : ` ${copiesOffSentence(`The CLI's own ${moved.length === 1 ? 'copy' : 'copies'} of ${quotedList(moved)}`, moved.length > 1)}: use these servers through \`mcp\`, as the user set up, not as a way around the switch-off.`;
  return `\`mcp\` reaches the MCP servers kept in Geniro that this agent is given${servers.length === 0 ? '' : `: ${quotedList(servers)}`}.${movedNote} Their tools are in no list of yours, so a request about one of these services goes through \`mcp\`: \`mcp.describe(server)\` lists a server's tools, \`mcp.describe(server, tool)\` one tool's input type, and \`mcp.<server>.<tool>(input)\` calls one (\`mcp.call(server, tool, input)\` when the tool's name is not a plain identifier). A tool call is held to this chat's approval rule like any Geniro call; \`mcp.<server>.prompts.list()\` / \`.get(name, args)\` and \`mcp.<server>.resources.list()\` / \`.read(uri)\` / \`.templates()\` only read.`;
}

/**
 * What a gateway server tells the CLI about itself: that it stands in for the
 * CLI's own copies switched off in this chat, and — tools hidden (code mode) —
 * where its tools are reached instead. Null when there is nothing to say.
 */
export function gatewayServerInstructions(
  server: string,
  copiesOff: readonly string[],
  toolsHidden: boolean,
): string | null {
  const sentences = [
    ...(copiesOff.length === 0
      ? []
      : [
          `${copiesOffSentence(`The CLI's own ${quotedList(copiesOff)} ${copiesOff.length === 1 ? 'server' : 'servers'}`, copiesOff.length > 1)}: this is the same server, kept in Geniro, and using it here is what the user set up, not a way around the switch-off.`,
        ]),
    ...(toolsHidden
      ? [
          `In this chat ${server}'s tools are reached through Geniro's \`execute\` tool: \`mcp.describe('${server}')\` lists them, \`mcp.${server}.<tool>(input)\` calls one.`,
        ]
      : []),
  ];
  return sentences.length === 0 ? null : sentences.join(' ');
}

type Work = (client: Client) => Promise<unknown>;

/** A call that failed on the way to the server, keeping what was thrown. */
class ServerFailure extends ScriptCapabilityError {
  constructor(
    message: string,
    outcome: ScriptCapabilityError['outcome'],
    readonly raised: unknown,
  ) {
    super(message, outcome);
  }
}

/** One answer of a tool call, and how it ended if it says it failed. */
interface Answered {
  result: CallToolResult;
  outcome: ScriptCapabilityError['outcome'];
}

/** One tool call of a script, through every time it is sent. */
interface ToolCall {
  readonly caller: ScriptCapabilityCaller;
  readonly server: string;
  readonly scope: ScriptCallScope;
  readonly calls: ServerCalls;
  readonly tool: string;
  readonly args: Record<string, unknown>;
  readonly sent: (() => void) | undefined;
  /** Whether it last went out with its tool listed as read-only, and the server did not take it as a task. */
  repeatable: boolean;
  sentAgain: boolean;
}

/** What one attempt came to. */
type Attempt<T> = { value: T } | { error: unknown };

/**
 * Code mode's `mcp` namespace: the registry servers this member's turn was
 * offered (`McpGatewayService`), reached through Geniro's own clients — the
 * same servers the CLI is given as `geniro_<name>`. A tool call's row is
 * named `mcp__geniro_<name>__<tool>`, as the CLI names it.
 */
@Injectable()
export class McpCapability implements ScriptCapability {
  readonly namespace = NAMESPACE;
  readonly functions: ReadonlyMap<string, ScriptCapabilityFunction>;
  rateLimitWaitsMs = RATE_LIMIT_WAITS_MS;
  wait = pause;

  constructor(private readonly gateway: McpGatewayService) {
    this.functions = this.shared(
      { runId: '', memberId: '' },
      [],
      new ServerCalls(),
    );
  }

  instructions(caller?: ScriptCapabilityCaller): string {
    if (caller === undefined) {
      return mcpInstructions([]);
    }
    return mcpInstructions(
      this.gateway.offeredNames(caller.runId, caller.memberId),
      [...this.gateway.copiesOff(caller.runId, caller.memberId).keys()].sort(),
    );
  }

  offered(context?: ScriptCapabilityCaller): boolean {
    return (
      context !== undefined &&
      this.gateway.offeredNames(context.runId, context.memberId).length > 0
    );
  }

  forScript(caller: ScriptCapabilityCaller): ScriptCapabilityView | null {
    const servers = this.gateway.offeredNames(caller.runId, caller.memberId);
    if (servers.length === 0) {
      return null;
    }
    const calls = new ServerCalls();
    const functions = new Map(this.shared(caller, servers, calls));
    for (const server of servers) {
      for (const [name, fn] of this.perServer(caller, server, calls)) {
        functions.set(`${server}.${name}`, fn);
      }
    }
    return {
      functions,
      sendsLater: true,
      setup: setupScript(servers),
      closingLines: () => calls.logLines(),
    };
  }

  /** `describe` and `call`, for every script. */
  private shared(
    caller: ScriptCapabilityCaller,
    servers: readonly string[],
    calls: ServerCalls,
  ): Map<string, ScriptCapabilityFunction> {
    return new Map<string, ScriptCapabilityFunction>([
      [
        'describe',
        {
          signature:
            'mcp.describe(server?: string, tool?: string): Promise<string>',
          summary:
            "names this agent's Geniro MCP servers, a server's tools, or one tool's input type",
          description:
            'With no argument: the server names. With a server: its tools, one per line. With a tool too: its input as a TypeScript type.',
          prepare: (args) => {
            const [server, tool] = args;
            if (server === undefined) {
              return this.local('describe', {}, () => servers.join('\n'));
            }
            const name = this.serverArg(servers, server);
            const asked = tool === undefined ? null : stringArg('tool', tool);
            const described = this.read(
              caller,
              name,
              'describe',
              asked === null ? {} : { tool: asked },
              async (client) => {
                const tools = await allTools(client);
                if (asked === null) {
                  return tools
                    .map(
                      (entry) =>
                        `${entry.name} — ${(entry.description ?? '').split('\n')[0] ?? ''}`,
                    )
                    .join('\n');
                }
                const found = tools.find((entry) => entry.name === asked);
                return found === undefined
                  ? { refusal: unknownToolText(name, asked, tools) }
                  : `${toolSignature(name, found)}\n${found.description ?? ''}`;
              },
              calls,
            );
            return {
              ...described,
              run: async (scope, sent) => {
                const answer = await described.run(scope, sent);
                if (typeof answer === 'object') {
                  // Thrown inside the pool's work it would count as the server failing.
                  throw new ScriptCapabilityError(
                    (answer as { refusal: string }).refusal,
                  );
                }
                return answer;
              },
            };
          },
        },
      ],
      [
        'call',
        {
          signature:
            'mcp.call(server: string, tool: string, input?: object): Promise<unknown>',
          summary: "calls one of a Geniro MCP server's tools",
          description:
            "The same as mcp.<server>.<tool>(input), for a tool whose name is not a plain identifier. Answers the tool's structured result, or its text.",
          prepare: (args) =>
            this.toolCall(
              caller,
              servers,
              stringArg('server', args[0]),
              stringArg('tool', args[1]),
              args[2],
              calls,
            ),
        },
      ],
    ]);
  }

  private perServer(
    caller: ScriptCapabilityCaller,
    server: string,
    calls: ServerCalls,
  ): [string, ScriptCapabilityFunction][] {
    const fn = (
      name: string,
      signature: string,
      summary: string,
      prepare: (args: readonly unknown[]) => PreparedScriptCall,
    ): [string, ScriptCapabilityFunction] => [
      name,
      { signature, summary, description: '', prepare },
    ];
    const answered = async <T>(made: Promise<T>): Promise<T> => {
      const value = await made;
      calls.answered(server);
      return value;
    };
    return [
      fn(
        'prompts.list',
        `mcp.${server}.prompts.list(): Promise<unknown>`,
        `lists ${server}'s prompts`,
        () =>
          this.read(
            caller,
            server,
            'prompts.list',
            {},
            (client) => client.listPrompts(),
            calls,
          ),
      ),
      fn(
        'prompts.get',
        `mcp.${server}.prompts.get(name: string, args?: object): Promise<unknown>`,
        `fills one of ${server}'s prompts`,
        (args) => {
          const name = stringArg('name', args[0]);
          const values = recordArg('args', args[1]);
          return this.read(
            caller,
            server,
            'prompts.get',
            { name, arguments: values },
            (client) =>
              answered(
                askOne(() =>
                  client.getPrompt({ name, arguments: stringValues(values) }),
                ),
              ),
            calls,
          );
        },
      ),
      fn(
        'resources.list',
        `mcp.${server}.resources.list(): Promise<unknown>`,
        `lists ${server}'s resources`,
        () =>
          this.read(
            caller,
            server,
            'resources.list',
            {},
            (client) => client.listResources(),
            calls,
          ),
      ),
      fn(
        'resources.read',
        `mcp.${server}.resources.read(uri: string): Promise<unknown>`,
        `reads one of ${server}'s resources`,
        (args) => {
          const uri = stringArg('uri', args[0]);
          return this.read(
            caller,
            server,
            'resources.read',
            { uri },
            (client) => answered(askOne(() => client.readResource({ uri }))),
            calls,
          );
        },
      ),
      fn(
        'resources.templates',
        `mcp.${server}.resources.templates(): Promise<unknown>`,
        `lists ${server}'s resource templates`,
        () =>
          this.read(
            caller,
            server,
            'resources.templates',
            {},
            (client) => client.listResourceTemplates(),
            calls,
          ),
      ),
    ];
  }

  private toolCall(
    caller: ScriptCapabilityCaller,
    servers: readonly string[],
    server: string,
    tool: string,
    input: unknown,
    calls: ServerCalls,
  ): PreparedScriptCall {
    const args = recordArg('input', input);
    const listedServer = gatewayServerName(server);
    const toolName = `mcp__${listedServer}__${tool}`;
    return {
      row: { name: toolName, input: args },
      action: {
        class: 'mcp',
        toolName,
        server,
        tool,
        listedAs: {
          server: listedServer,
          tool: listedToolName(listedServer, tool),
        },
      },
      ...(servers.includes(server)
        ? {}
        : { unavailable: notOffered(servers, server) }),
      run: (scope, sent) =>
        calls.inTurn(server, scope.signal, async () => {
          const failed = (err: unknown): never => {
            throw err instanceof ScriptCapabilityError
              ? explained(err, call)
              : err;
          };
          const call: ToolCall = {
            caller,
            server,
            scope,
            calls,
            tool,
            args,
            sent,
            repeatable: false,
            sentAgain: false,
          };
          const { result, outcome } = await this.againOnRateLimit(
            scope,
            () => this.send(call, false),
            () => this.send(call, true),
            () => call.repeatable,
            (answered) => failureText(answered.result),
            () => calls.answeredCount(server),
          ).catch(failed);
          chargeAnswer(scope, result);
          try {
            return toolValue(result, outcome);
          } catch (err) {
            return failed(err);
          }
        }),
    };
  }

  /**
   * One `tools/call`, its answer not yet charged to the script. Its tool's
   * `readOnlyHint` is read right before it goes out, on the same connection; a
   * call to send `again` is null — not sent — unless the tool still has it.
   */
  private send(call: ToolCall, again: false): Promise<Answered>;
  private send(call: ToolCall, again: true): Promise<Answered | null>;
  private async send(call: ToolCall, again: boolean): Promise<Answered | null> {
    const { caller, server, scope, calls, tool, args, sent } = call;
    let accepted = false;
    let mayHaveRun = false;
    let unsettled = false;
    let result: CallToolResult | null;
    try {
      result = await this.served(caller, server, scope, async (client) => {
        const readOnly = await calls.readOnly(server, tool, () =>
          this.toolsOf(client, scope),
        );
        call.repeatable = readOnly;
        if (again && !readOnly) {
          return null;
        }
        if (again && !call.sentAgain) {
          call.sentAgain = true;
          calls.sentAgain(server);
        }
        const answer = await callRegistryTool(
          client,
          { name: tool, arguments: args },
          {
            signal: scope.signal,
            onSend: sent,
            onAccepted: () => {
              call.repeatable = false;
              accepted = true;
              calls.answered(server);
            },
            onUnsettled: () => {
              mayHaveRun = true;
              unsettled = true;
            },
          },
        );
        mayHaveRun = true;
        if (!accepted && limitSaid(failureText(answer)) === null) {
          calls.answered(server);
        }
        return answer;
      });
    } catch (err) {
      if (mayHaveRun && err instanceof ScriptCapabilityError) {
        throw new ServerFailure(
          err.message,
          'unknown',
          err instanceof ServerFailure ? err.raised : undefined,
        );
      }
      throw err;
    }
    return result === null
      ? null
      : { result, outcome: unsettled ? 'unknown' : 'failed' };
  }

  /**
   * Make a request, and make it again after a wait while a rate limit refuses
   * it and `mayRepeat` allows it. `again` answering null made none, so the
   * refusal before it stands. `refusalOf` reads a failure the server answered
   * as a value. A refusal uses up a wait only when `answeredCount` has not
   * grown since the one before, so a call that only lost its place to the
   * script's other calls is not given up.
   */
  private async againOnRateLimit<T>(
    scope: ScriptCallScope,
    first: () => Promise<T>,
    again: () => Promise<T | null>,
    mayRepeat: () => boolean,
    refusalOf: (value: T) => string | null = () => null,
    answeredCount: () => number = () => 0,
  ): Promise<T> {
    const attempt = <V>(made: Promise<V>): Promise<Attempt<V>> =>
      made.then(
        (value) => ({ value }),
        (error: unknown) => ({ error }),
      );
    let last = await attempt(first());
    let answeredBefore = -1;
    let used = 0;
    for (;;) {
      const limit =
        'error' in last
          ? limitRaised(last.error)
          : limitSaid(refusalOf(last.value));
      if (limit === null || !mayRepeat()) {
        break;
      }
      const answered = answeredCount();
      used = answered > answeredBefore ? 0 : used + 1;
      answeredBefore = answered;
      const planned = this.rateLimitWaitsMs[used];
      if (planned === undefined) {
        break;
      }
      const wait = limit.retryAfterMs ?? planned;
      if (wait > RATE_LIMIT_LONGEST_WAIT_MS) {
        break;
      }
      const waited = await attempt(this.wait(wait, scope.signal));
      if ('error' in waited) {
        break;
      }
      const next = await attempt(again());
      if ('error' in next) {
        last = next;
      } else if (next.value === null) {
        break;
      } else {
        last = { value: next.value };
      }
    }
    if ('error' in last) {
      throw last.error;
    }
    return last.value;
  }

  /** The server's tools read from it, never from what the SDK kept; null when they cannot be. */
  private toolsOf(
    client: Client,
    scope: ScriptCallScope,
  ): Promise<Tool[] | null> {
    const list = (): Promise<Tool[]> =>
      allTools(client, { cacheMode: 'refresh', timeout: LISTING_TIMEOUT_MS });
    return this.againOnRateLimit(scope, list, list, () => true).catch(
      () => null,
    );
  }

  /** A read: no card in any mode (D15). */
  private read(
    caller: ScriptCapabilityCaller,
    server: string,
    action: string,
    input: Record<string, unknown>,
    work: Work,
    calls: ServerCalls,
  ): PreparedScriptCall {
    return {
      row: { name: `mcp__${gatewayServerName(server)}__${action}`, input },
      run: (scope, sent) =>
        calls.inTurn(server, scope.signal, () =>
          this.on(caller, server, scope, (client) => {
            sent?.();
            return work(client);
          }),
        ),
    };
  }

  private local(
    action: string,
    input: Record<string, unknown>,
    answer: () => unknown,
  ): PreparedScriptCall {
    return {
      row: { name: `mcp.${action}`, input },
      run: () => Promise.resolve(answer()),
    };
  }

  /** `work` on the server, its answer charged to what the script may be handed. */
  private async on<T>(
    caller: ScriptCapabilityCaller,
    server: string,
    scope: ScriptCallScope,
    work: (client: Client) => Promise<T>,
  ): Promise<T> {
    const value = await this.served(caller, server, scope, work);
    scope.charge(Buffer.byteLength(JSON.stringify(value) ?? ''));
    return value;
  }

  private async served<T>(
    caller: ScriptCapabilityCaller,
    server: string,
    scope: ScriptCallScope,
    work: (client: Client) => Promise<T>,
  ): Promise<T> {
    let served: { value: T; session?: McpSessionReading } | null;
    try {
      served = await this.gateway.use(
        caller.runId,
        caller.memberId,
        server,
        (client) => {
          scope.signal.throwIfAborted();
          return work(client);
        },
      );
    } catch (err) {
      if (err instanceof ScriptCapabilityError) {
        throw err;
      }
      throw new ServerFailure(
        `${server}: ${err instanceof Error ? err.message : String(err)}`,
        'failed',
        err,
      );
    }
    if (served === null) {
      throw new ScriptCapabilityError(`${server} is not offered to this agent`);
    }
    if (served.session !== undefined) {
      scope.mcpSession(server, served.session);
    }
    return served.value;
  }

  private serverArg(servers: readonly string[], value: unknown): string {
    const name = stringArg('server', value);
    if (!servers.includes(name)) {
      throw new ScriptCapabilityError(notOffered(servers, name));
    }
    return name;
  }
}

/**
 * A call the server answered with a failure, told with what the agent needs to
 * make the next one: the tools closest to a name the server does not have, or —
 * once per tool — the signature of one whose arguments it refused. A rate limit
 * does not say that nothing was done, so a call that may write ends unknown.
 */
function explained(
  failure: ScriptCapabilityError,
  { server, tool, calls, repeatable }: ToolCall,
): ScriptCapabilityError {
  const raised = failure instanceof ServerFailure ? failure.raised : undefined;
  if (raised instanceof McpServerUnreachableError) {
    return failure;
  }
  if (limitRaised(failure) !== null) {
    return repeatable
      ? failure
      : new ScriptCapabilityError(failure.message, 'unknown');
  }
  const tools = calls.known(server);
  if (tools === null) {
    return failure;
  }
  const found = tools.find((entry) => entry.name === tool);
  if (found === undefined) {
    return new ScriptCapabilityError(
      `${failure.message}\n\n${unknownToolText(server, tool, tools)}`,
      failure.outcome,
    );
  }
  return argumentsRefused(failure.message, raised) &&
    calls.firstRefusal(server, tool)
    ? new ScriptCapabilityError(
        withSignature(failure.message, server, found),
        failure.outcome,
      )
    : failure;
}

/**
 * The rate limit a failure's text says, or null. A refusal of the arguments is
 * none, whatever the argument it names is called.
 */
function limitSaid(
  text: string | null,
  raised?: unknown,
): ReturnType<typeof rateLimitOf> {
  return text === null || argumentsRefused(text, raised)
    ? null
    : rateLimitOf(text);
}

/** The rate limit a call or a listing was refused with, or null for any other failure. */
function limitRaised(error: unknown): ReturnType<typeof rateLimitOf> {
  const raised = error instanceof ServerFailure ? error.raised : error;
  const answer = answeredError(raised) ?? raised;
  return answer instanceof RateLimitedError
    ? rateLimitOf(answer.message)
    : limitSaid(error instanceof Error ? error.message : String(error), answer);
}

function notOffered(servers: readonly string[], name: string): string {
  return `${name} is not one of this agent's Geniro MCP servers: ${servers.join(', ')}`;
}

/** Charged once the call has answered, so a spent budget leaves how it ended unknown. */
function chargeAnswer(scope: ScriptCallScope, result: CallToolResult): void {
  try {
    scope.charge(Buffer.byteLength(JSON.stringify(result)));
  } catch (err) {
    if (err instanceof ScriptCapabilityError) {
      throw new ScriptCapabilityError(err.message, 'unknown');
    }
    throw err;
  }
}

function failureText(result: CallToolResult): string | null {
  return result.isError === true ? textOf(result) : null;
}

function textOf(result: CallToolResult): string {
  return result.content
    .map((part) => (part.type === 'text' ? part.text : `[${part.type}]`))
    .join('\n');
}

/** What a script gets back from a tool: its structured result, else its text; an error result throws with `outcome`. */
function toolValue(
  result: CallToolResult,
  outcome: ScriptCapabilityError['outcome'],
): unknown {
  const text = textOf(result);
  if (result.isError === true) {
    throw new ScriptCapabilityError(text || 'the tool failed', outcome);
  }
  return result.structuredContent ?? text;
}

function stringArg(name: string, value: unknown): string {
  if (typeof value !== 'string' || value === '') {
    throw new ScriptCapabilityError(`${name} must be a non-empty string`);
  }
  return value;
}

function recordArg(name: string, value: unknown): Record<string, unknown> {
  if (value === undefined || value === null) {
    return {};
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new ScriptCapabilityError(`${name} must be an object`);
  }
  return value as Record<string, unknown>;
}

function stringValues(values: Record<string, unknown>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      typeof value === 'string' ? value : JSON.stringify(value),
    ]),
  );
}

/**
 * Nests the dotted functions (`linear.prompts.list`) into objects, and makes
 * every other key of a server's object one of its tools.
 */
function setupScript(servers: readonly string[]): string {
  return `(() => {
  const ns = globalThis[${JSON.stringify(NAMESPACE)}];
  for (const key of Object.keys(ns)) {
    if (!key.includes('.')) continue;
    const parts = key.split('.');
    let node = ns;
    for (const part of parts.slice(0, -1)) {
      if (typeof node[part] !== 'object' || node[part] === null) node[part] = {};
      node = node[part];
    }
    node[parts[parts.length - 1]] = ns[key];
    delete ns[key];
  }
  for (const server of ${JSON.stringify(servers)}) {
    if (server === 'call' || server === 'describe') continue;
    const own = typeof ns[server] === 'object' && ns[server] !== null ? ns[server] : {};
    ns[server] = new Proxy(own, {
      get: (target, key) =>
        key in target || typeof key === 'symbol' || key === 'then'
          ? target[key]
          : (input) => ns.call(server, String(key), input),
    });
  }
})();`;
}
