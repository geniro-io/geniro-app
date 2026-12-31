import {
  type HostToolFailure,
  HostToolFailureSchema,
} from '../../agents/chat.types';
import type {
  McpCallContext,
  McpListContext,
  McpTool,
  McpToolImage,
  McpToolIndexHint,
  McpToolListing,
  McpToolResult,
} from '../mcp.types';

/**
 * The shared shape of every tool geniro writes for its own MCP endpoint.
 *
 * One tool is one directory under `tools/`, laid out the same way every time:
 *
 * - `<tool>.tool.ts` — the class: when the tool is offered and what a call does
 * - `<tool>.instructions.ts` — the description a model reads, which is the
 *   tool's routing logic and by far its largest part
 * - `<tool>.schema.ts` — the argument schema, its field descriptions included
 * - `<tool>.reader.ts` — reading the model's arguments and wording the result
 *
 * A subclass names itself and fills four hooks; listing and dispatch are
 * concrete here, so no tool can list itself in a shape another tool does not.
 */
export abstract class BaseMcpTool implements McpTool {
  /** The tool's name on the wire. */
  abstract readonly name: string;

  /**
   * `_meta` for the listing row, when the tool needs one. Only the call tools
   * and `goals` do (`ALWAYS_LOADED_TOOL_META`).
   */
  protected readonly meta: Record<string, unknown> | null = null;

  /** Whether this asker is offered the tool right now. */
  protected abstract isOffered(context: McpListContext): boolean;

  /** A call is not checked against the listing, so the gate is asked again. */
  protected mayRun(context: McpCallContext): boolean {
    return context.offeredThere === true || this.isOffered(context);
  }

  /** The description a model reads — `<tool>.instructions.ts`. */
  protected abstract instructions(context: McpListContext): string;

  /** The argument schema — `<tool>.schema.ts`. */
  protected abstract inputSchema(
    context: McpListContext,
  ): Record<string, unknown>;

  /** Answer one call of this tool. Never throws. */
  protected abstract run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult>;

  protected catalogHint(): McpToolIndexHint | null {
    return null;
  }

  names(): readonly string[] {
    return [this.name];
  }

  indexHint(name: string): McpToolIndexHint | null {
    return name === this.name ? this.catalogHint() : null;
  }

  handles(name: string): boolean {
    return name === this.name;
  }

  list(context: McpListContext): McpToolListing[] {
    if (!this.isOffered(context)) {
      return [];
    }
    return [
      {
        name: this.name,
        description: this.instructions(context),
        inputSchema: this.inputSchema(context),
        ...(this.meta === null ? {} : { _meta: this.meta }),
      },
    ];
  }

  call(
    _name: string,
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    return this.run(args, context);
  }

  /**
   * A call that WAITS, on a callee or on the user's press, is run under a signal
   * that trips on either way its reader can go: the socket closing (`gone`), or
   * the client's own `notifications/cancelled` for this request — which
   * cursor-agent sends at its 60s deadline while keeping the POST open, so
   * `gone` alone never trips. An abandoned `await_agent` consumes nothing, and
   * an abandoned card is not answered into a call nobody reads.
   */
  protected waiting<TOutcome>(
    context: McpCallContext,
    call: (signal: AbortSignal) => Promise<TOutcome>,
  ): Promise<TOutcome> {
    const { gone } = context;
    return context.whileCancellable((cancelled) =>
      call(gone ? AbortSignal.any([gone, cancelled]) : cancelled),
    );
  }

  /** A plain text answer. */
  protected text(text: string, isError = false): McpToolResult {
    return { content: [{ type: 'text', text }], isError };
  }

  /** An answer that opens with a note and ends with one JSON document. */
  protected noteThenJson(text: string): McpToolResult {
    return { ...this.text(text), noteThenJson: true };
  }

  /** `result` with pictures served after its text. */
  protected withImages(
    result: McpToolResult,
    images: McpToolImage[],
  ): McpToolResult {
    return { ...result, images };
  }

  /**
   * A text answer to `outcome`, carrying its failure mark when the outcome says
   * the call failed inside geniro, and the answer-follows mark when it is a
   * posted card, whose verdict starts a turn of its own.
   */
  protected answerTo(
    outcome: object,
    text: string,
    isError = false,
  ): McpToolResult {
    const failure = HostToolFailureSchema.safeParse(
      (outcome as { failure?: unknown }).failure,
    );
    const answer = failure.success
      ? { ...this.text(text, isError), failure: failure.data }
      : this.text(text, isError);
    return 'status' in outcome && outcome.status === 'posted'
      ? { ...answer, answerFollows: true }
      : answer;
  }

  /** A call that failed inside geniro: the error the agent reads, marked for the daemon's own flag. */
  protected failedInGeniro(
    text: string,
    failure: HostToolFailure = 'internal',
  ): McpToolResult {
    return { ...this.text(text, true), failure };
  }

  /** A malformed call, answered in-protocol rather than thrown. */
  protected invalidArgs(reason: string): McpToolResult {
    return this.text(`INVALID_ARGS: ${reason}`, true);
  }
}
