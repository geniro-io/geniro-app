import type { RequestId } from '@modelcontextprotocol/server';

import type { HostToolFailure } from '../agents/chat.types';
import type { MemoryActor } from '../memory/memory.types';
import type { MemoryService } from '../memory/services/memory.service';
import type { RunPlace } from '../projects/projects.types';

/**
 * One row of a `tools/list` answer — what a model reads about a tool.
 *
 * Key order is part of the wire: the listing is serialized as built, so a
 * tool writes `name`, `description`, `inputSchema` and then (only the call
 * tools) `_meta`, in that order.
 */
export type McpToolListing = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  _meta?: Record<string, unknown>;
};

/** What a tool adds to its line of `execute`'s catalog: `input` stands in for the keys its schema needs, `note` follows the line. */
export type McpToolIndexHint = {
  input?: string;
  /** Keys whose allowed values the generated input prints. */
  inlineEnums?: readonly string[];
  note?: string;
};

/** One picture a tool hands back beside its text: base64 png, as the MCP `image` part carries it. */
export type McpToolImage = { data: string; mimeType: 'image/png' };

/**
 * What one `tools/call` answers: the text the agent reads back, and any
 * pictures served after it (`McpServerService` turns them into MCP `image`
 * parts; `content` stays text-only so no other tool's answer changes).
 *
 * A type alias rather than an interface, like {@link McpToolListing}: the SDK
 * types a handler's result with an index signature, which an interface never
 * satisfies.
 */
export type McpToolResult = {
  content: { type: 'text'; text: string }[];
  isError: boolean;
  images?: McpToolImage[];
  /** Set when the call failed inside geniro (storage, the database, a bridge) rather than being refused, whether or not the answer is worded as an error; never sent to the agent. */
  failure?: HostToolFailure;
  /** Set on a card's answer: the verdict reaches the agent as a message of its own, so a code-mode script that handed its call back is not told the outcome too. Never sent on the wire. */
  answerFollows?: true;
  /** Set when the user's Stop ended the call: a code-mode script that handed it back tells the agent nothing, so no late answer starts a stopped agent again. Never sent on the wire. */
  endedByStop?: true;
  /** Set when the text is a note and then one JSON document that runs to its end: a code-mode script reads the document. Never sent on the wire. */
  noteThenJson?: true;
  /** Set on an `execute` answer whose error is the one a `geniro` call inside the script answered, which was counted as that tool's own. Never sent on the wire. */
  failedInCall?: true;
  /** An error answer that is the tool working as meant: nothing flags it. */
  expected?: true;
};

/** WHO a listing is for: one member of one run, in one of its conversations. */
export interface McpListContext {
  runId: string;
  memberId: string;
  /**
   * The callee conversation the asking process speaks in — the endpoint's
   * last segment — or null for the member's own. Non-null means the asker is
   * answering a call, which changes what some tools tell it.
   */
  conversationId: string | null;
}

/**
 * WHO is calling, and the two seams a call that WAITS needs.
 *
 * Built per request by `McpServerService`, which owns both seams: the
 * cancellation map outlives the stateless SDK server a request is answered on,
 * so no tool could keep it itself.
 */
export interface McpCallContext extends McpListContext {
  /**
   * The caller key (`callerKey(memberId, conversationId)`) — a CONVERSATION,
   * not a member, for the call tools' ownership rules.
   */
  caller: string;
  /** The JSON-RPC id of this call, as the client numbered it. */
  requestId: RequestId;
  /**
   * Trips when the HTTP request being served goes away. Absent for a server
   * built outside a request (a test).
   */
  gone?: AbortSignal;
  /**
   * When a code-mode script must hand back (ms since the epoch). A tool that
   * may wait for its own work answers before it; absent on a direct call.
   */
  answerBy?: number;
  /**
   * True when the LAN gateway proxied this request from a paired device
   * (`auth/remote-marker.ts`). A tool that acts with the Mac user's own
   * logins (sharing a page) refuses on it.
   */
  remote: boolean;
  /** A chat this Geniro started asks from the machine it works on, which offered the tool there. */
  offeredThere?: true;
  /** When it was said, where this Mac was away then. */
  late?: Date;
  /** A change of a card asked again under the same id is not made twice. */
  once?: string;
  /**
   * Set only on a call a code-mode script made: the `id` of that call's own
   * `tool_call` row. Every row a tool writes for the call carries it
   * (`rowOriginOf`), so the transcript draws the row inside the script's card.
   */
  scriptCallId?: string;
  /**
   * Run a PARKING call under a signal the client's own
   * `notifications/cancelled` for this request can trip. Only a tool that
   * waits — on a person, on a callee, or on downloads (`show_gallery`) — needs
   * it.
   */
  whileCancellable<TOutcome>(
    call: (signal: AbortSignal) => Promise<TOutcome>,
  ): Promise<TOutcome>;
}

/**
 * The contract every entry on geniro's MCP endpoint meets.
 *
 * An ENTRY rather than a tool, because one entry may serve several names: the
 * board tools are written by the tasks module and offered through one entry
 * (`tools/board/board.tools.ts`). Every tool geniro writes itself is one name,
 * and extends the shared base, `BaseMcpTool`.
 */
export interface McpTool {
  /** Every name this entry can serve, whoever asks — what the usage counters register. */
  names(): readonly string[];
  /** Whether a `tools/call` of this name is this entry's to answer. */
  handles(name: string): boolean;
  /** What this entry offers one asker right now — empty when nothing. */
  list(context: McpListContext): McpToolListing[];
  indexHint?(name: string): McpToolIndexHint | null;
  /** Answer one call. Never throws: a refusal is an answer the agent reads. */
  call(
    name: string,
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult>;
}

/**
 * A tool's arguments as its reader found them: the query it asks, or the
 * reason it cannot be read — answered as INVALID_ARGS.
 */
export type ToolArgs<TQuery> =
  { ok: true; query: TQuery } | { ok: false; error: string };

/** Where a shared-memory call stands: the run's project and team and who is calling. */
export interface MemoryCallScope {
  /** The memory the run works with. */
  memory: MemoryService;
  place: RunPlace;
  actor: MemoryActor;
  /** The team member calling, or the chat's own member id. */
  memberId: string;
}
