import type { ScriptAction } from '../../agents/utils/script-action-policy';
import type { McpSessionReading } from '../../mcp-registry/mcp-registry.types';

/**
 * How a call ended, as a failed script's `started` list and the call's own row
 * say it. `unknown`: it went out and nothing says how it ended.
 */
export type ScriptCallOutcome = 'done' | 'failed' | 'unknown';

/**
 * A namespace of a code-mode script beside `geniro` (`fs`), whose functions
 * the daemon serves itself rather than through a Geniro tool.
 */
export interface ScriptCapability {
  /** The global the script reaches it by. */
  readonly namespace: string;
  /**
   * Whether this turn's scripts get the namespace (its switch, the tools
   * mode, what this member was offered).
   */
  offered(context?: ScriptCapabilityCaller): boolean;
  /** One paragraph of `execute`'s description: what the namespace reaches for this caller, and its rules. */
  instructions(caller?: ScriptCapabilityCaller): string;
  readonly functions: ReadonlyMap<string, ScriptCapabilityFunction>;
  /** Those this caller gets, when that depends on whose chat it is — absent: {@link functions}. */
  functionsFor?(
    caller?: ScriptCapabilityCaller,
  ): ReadonlyMap<string, ScriptCapabilityFunction>;
  /**
   * The namespace one script gets, when it depends on who runs it — absent:
   * {@link functions} as they are. Null leaves the namespace out.
   */
  forScript?(caller: ScriptCapabilityCaller): ScriptCapabilityView | null;
}

export function functionsOf(
  capability: ScriptCapability,
  caller?: ScriptCapabilityCaller,
): ReadonlyMap<string, ScriptCapabilityFunction> {
  return capability.functionsFor?.(caller) ?? capability.functions;
}

/** Who a script runs for. */
export interface ScriptCapabilityCaller {
  runId: string;
  memberId: string;
}

/** One script's own copy of a namespace. */
export interface ScriptCapabilityView {
  functions: ReadonlyMap<string, ScriptCapabilityFunction>;
  /**
   * Its calls go out partway through `PreparedScriptCall.run`, which says so
   * through `sent`, and never once their scope's signal has tripped: it does
   * for a call still not out when its script stops, whatever it waits for.
   * Absent: running a call is sending it.
   */
  sendsLater?: true;
  /** Lines the namespace adds to the script's `logs` once the script is over. */
  closingLines?(): readonly string[];
  /**
   * JavaScript run in the script's realm once the namespace exists, before
   * the script: it may nest a dotted function name (`a.b`) into objects or
   * wrap one in a proxy. The namespace is `globalThis[<namespace>]`.
   */
  setup?: string;
}

export interface ScriptCapabilityFunction {
  /** The call as TypeScript, e.g. `fs.read(path: string): Promise<…>`. */
  readonly signature: string;
  /** What `<namespace>.describe(name)` says first below the signature, in one sentence. */
  readonly summary: string;
  /** What `<namespace>.describe(name)` adds below the summary; empty when nothing. */
  readonly description: string;
  /**
   * Read the script's arguments into the call to make — a relative path read
   * against `folder`, the turn's own — or throw a {@link ScriptCapabilityError}
   * saying what is wrong with them.
   */
  prepare(args: readonly unknown[], folder: string): PreparedScriptCall;
}

export interface PreparedScriptCall {
  /**
   * The transcript row the call is shown as: named and shaped like the CLI's
   * own tool for the same action, so every reader of rows draws it as one.
   */
  row: { name: string; input: Record<string, unknown> };
  /**
   * What the call does, for the policy it is held to before it runs
   * (`decideScriptAction`): the run's approval mode, the CLI's own permission
   * rules and hooks, this chat's grants — a card, shaped as `row`, when they
   * ask. Absent: the call is held to nothing (a local answer, a prompt read).
   */
  action?: ScriptAction;
  /**
   * Why this call can never go out: it is listed as failed with this text, and
   * neither the policy nor the user is asked.
   */
  unavailable?: string;
  /**
   * The action where the call lands, resolved before the policy decides it —
   * a file change on its real path, links followed and letter case as on
   * disk — so the policy and the card judge what will be written. Throws a
   * {@link ScriptCapabilityError} for a call that cannot land; absent: the
   * policy decides {@link action} as written.
   */
  land?(scope: ScriptCallScope): Promise<ScriptAction>;
  /**
   * Resolves with what the script gets back, or throws a {@link ScriptCapabilityError}.
   * `sent` is for a namespace that sends later (`ScriptCapabilityView.sendsLater`).
   */
  run(scope: ScriptCallScope, sent?: () => void): Promise<unknown>;
  /**
   * How a call {@link run} resolved ended, where what it resolved with can say
   * it did not do what was asked; absent: it is done.
   */
  outcomeOf?(value: unknown): ScriptCallOutcome;
}

/** What one script lends each call of a capability. */
export interface ScriptCallScope {
  /** The run the script acts for — what a command it starts is tagged with. */
  runId: string;
  /** The team member whose script it is, whose commits a command marks; absent in a chat. */
  memberId?: string | null;
  /** The conversation it speaks in, whose turn's GitHub account a command acts as. */
  caller: string;
  /** The folders the script may read, real paths, the run's own first. */
  roots(): Promise<readonly string[]>;
  /**
   * The scratchpad of the CLI session the script's agent is in now, a real
   * path, or null while there is none; reached by `fs` alone, beside
   * {@link roots}.
   */
  scratchpad(): Promise<string | null>;
  /** Trips when the script is stopped or the agent's request went away. */
  signal: AbortSignal;
  /** Count bytes handed to the script; throws once the script's budget is spent. */
  charge(bytes: number): void;
  /**
   * Whether a real path is one the CLI's own deny rules keep from reading, so
   * a listing or search never hands it to the script.
   */
  readDenied(): Promise<(path: string) => boolean>;
  /** Count bytes the script writes; throws once its write budget is spent. */
  chargeWrite(bytes: number): void;
  /** Record a file the script changed, by its real path, for `execute`'s `effects`. */
  changed(path: string): void;
  /** Record which connection of a command server a call was served by, for `execute`'s `effects`. */
  mcpSession(server: string, session: McpSessionReading): void;
  /** Run `work` after every earlier work of this script under the same key has settled: one file's changes one at a time. */
  oneAtATime<T>(key: string, work: () => Promise<T>): Promise<T>;
}

/** A refusal the script is told about as it is, as a `GeniroToolError` of kind `tool`. */
export class ScriptCapabilityError extends Error {
  override readonly name = 'ScriptCapabilityError';

  constructor(
    message: string,
    /** `unknown` where what the call asked for may still have happened. */
    readonly outcome: Exclude<ScriptCallOutcome, 'done'> = 'failed',
  ) {
    super(message);
  }
}

/** "`a` and `b`", "`a`, `b` and `c`". */
export function quotedList(names: readonly string[]): string {
  const quoted = names.map((name) => `\`${name}\``);
  return quoted.length <= 1
    ? (quoted[0] ?? '')
    : `${quoted.slice(0, -1).join(', ')} and ${quoted.at(-1) ?? ''}`;
}

/** The parameters of a signature's parameter list, split at its top-level commas. */
function topLevelParameters(list: string): string[] {
  const parameters: string[] = [];
  let depth = 0;
  let start = 0;
  for (let at = 0; at < list.length; at += 1) {
    const char = list[at];
    if (char === '{' || char === '[' || char === '(' || char === '<') {
      depth += 1;
    } else if (char === '}' || char === ']' || char === ')' || char === '>') {
      depth -= 1;
    } else if (char === ',' && depth === 0) {
      parameters.push(list.slice(start, at));
      start = at + 1;
    }
  }
  parameters.push(list.slice(start));
  return parameters.map((parameter) => parameter.trim()).filter(Boolean);
}

/** `execute`'s index line for one function of a capability: its name and its parameters' names, `fs.read(path, options?)`. */
export function capabilityIndexLine(fn: ScriptCapabilityFunction): string {
  const open = fn.signature.indexOf('(');
  const close = fn.signature.lastIndexOf('): ');
  if (open === -1 || close < open) {
    return fn.signature;
  }
  const names = topLevelParameters(fn.signature.slice(open + 1, close)).map(
    (parameter) => parameter.split(':')[0]?.trim() ?? parameter,
  );
  return `${fn.signature.slice(0, open)}(${names.join(', ')})`;
}

/** What `<namespace>.describe(name)` answers. */
export function describeCapabilityFunction(
  fn: ScriptCapabilityFunction,
): string {
  return [fn.signature, fn.summary, fn.description]
    .filter((part) => part !== '')
    .join('\n');
}
