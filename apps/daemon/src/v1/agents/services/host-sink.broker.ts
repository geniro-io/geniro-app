import { Logger } from '@nestjs/common';

import type { HostToolFailure } from '../chat.types';

/**
 * The outcome every host tool answers with when its call could not be
 * delivered — the one member each of their outcome unions shares.
 *
 * Named here rather than restated per tool because {@link HostSinkBroker.deliver}
 * is what produces it: a tool declares the SHAPES it can succeed with, and the
 * failure half is the broker's to say.
 */
export interface HostSinkUnavailable {
  status: 'unavailable';
  reason: string;
  /** Set when the call failed inside geniro rather than finding nobody to receive it. */
  failure?: HostToolFailure;
}

/** {@link HostSinkUnavailable} for a call that failed inside geniro: what the daemon flags itself. */
export function failedInside(reason: string): HostSinkUnavailable {
  return { status: 'unavailable', reason, failure: 'internal' };
}

/** How a sink was installed, beside the sink itself. */
export interface HostSinkOptions {
  /**
   * The turn's CLI will not hold the call open for the user, so a parking tool
   * answers at once and its listing says so (`hostQuestionDeferredReason`).
   */
  answersAtOnce?: boolean;
  /**
   * Read live at every listing and call: whether the member, speaking in this
   * conversation (null for its own), is offered the tool now. Absent offers it
   * in every conversation.
   */
  offeredTo?: (conversationId: string | null) => boolean;
}

interface HostSinkEntry<TSink> {
  sink: TSink;
  answersAtOnce: boolean;
  offeredTo: ((conversationId: string | null) => boolean) | null;
}

/**
 * The rendezvous behind every one of geniro's OWN tools — the half that is the
 * same for all of them.
 *
 * A host tool always has two ends in different modules: the MCP endpoint knows
 * how to receive the call (`McpServerService`), and the turn that owns the run
 * knows how to act on it — put a card on screen, allocate a seq, persist an
 * item. Whoever runs the turn installs a sink for the length of that turn; the
 * tool looks one up. Nothing in here writes a row, tracks an approval or
 * touches the event bus: doing any of that would make this a SECOND producer of
 * the same transcript row, free to disagree with the one seam every other row
 * goes through.
 *
 * In memory and per LAUNCH, deliberately. A sink closes over a live turn — its
 * seq allocator, its parked promises — so an entry that outlived the turn would
 * file rows against a conversation nothing is watching, or be answered into
 * nothing. A sink that closes over none of that may outlive the turn, which is
 * what a CLI working by itself between turns needs (`ChatService.keepHostTools`).
 *
 * Subclasses add only what is genuinely per-tool: the public verb (`canAsk` /
 * `ask`, `canReport` / `report`), the sentence said when no turn is running, and
 * the sink's own signature. Extracted at the THIRD tool rather than the second —
 * the identity-checked disposer and the never-throwing delivery below are both
 * subtle enough that a third hand-written copy was the real risk.
 */
export abstract class HostSinkBroker<TSink> {
  /**
   * Named for the concrete subclass, so a log line still says which tool failed
   * without every subclass declaring its own logger.
   */
  protected readonly logger = new Logger(this.constructor.name);
  private readonly sinks = new Map<string, HostSinkEntry<TSink>>();

  private key(runId: string, memberId: string): string {
    return `${runId}::${memberId}`;
  }

  /**
   * Install the sink for one member's turn; the returned disposer removes it.
   *
   * A disposer rather than a keyed `unregister(runId, nodeId)`, and the
   * distinction is load-bearing: settle paths run late and out of order, so a
   * keyed removal would silently tear down the sink a LATER turn of the same run
   * had already installed. The identity check is what makes a stale disposer a
   * no-op instead. It compares the entry, not the sink, so re-registering the
   * same function still gets a disposer of its own.
   *
   * `options` live in the entry and go with it, so a later turn of the same
   * run never inherits them.
   */
  register(
    runId: string,
    memberId: string,
    sink: TSink,
    options: HostSinkOptions = {},
  ): () => void {
    const key = this.key(runId, memberId);
    const entry: HostSinkEntry<TSink> = {
      sink,
      answersAtOnce: options.answersAtOnce ?? false,
      offeredTo: options.offeredTo ?? null,
    };
    this.sinks.set(key, entry);
    return () => {
      if (this.sinks.get(key) === entry) {
        this.sinks.delete(key);
      }
    };
  }

  /**
   * Whether this member currently has a sink — what every subclass's `canX` gate
   * answers, and what gates the TOOL LISTING, so an agent is never offered a
   * tool whose output nobody would receive.
   */
  protected has(runId: string, memberId: string): boolean {
    return this.sinks.has(this.key(runId, memberId));
  }

  /** {@link has}, held to the sink's {@link HostSinkOptions.offeredTo}. */
  protected offers(
    runId: string,
    memberId: string,
    conversationId: string | null,
  ): boolean {
    const entry = this.sinks.get(this.key(runId, memberId));
    return (
      entry !== undefined &&
      (entry.offeredTo === null || entry.offeredTo(conversationId))
    );
  }

  /** Every sink installed for one run, whichever member it serves. */
  protected sinksOfRun(runId: string): TSink[] {
    const prefix = this.key(runId, '');
    return [...this.sinks]
      .filter(([key]) => key.startsWith(prefix))
      .map(([, entry]) => entry.sink);
  }

  /** This member's sink as it stands, for a gate that reads what the sink carries. */
  protected sinkOf(runId: string, memberId: string): TSink | undefined {
    return this.sinks.get(this.key(runId, memberId))?.sink;
  }

  /**
   * Whether this member's sink was installed for a CLI that will not hold the
   * call open (see {@link HostSinkOptions.answersAtOnce}). False with no sink.
   */
  protected sinkAnswersAtOnce(runId: string, memberId: string): boolean {
    return this.sinks.get(this.key(runId, memberId))?.answersAtOnce ?? false;
  }

  /**
   * Hand the call to this member's sink and resolve with what happened.
   *
   * Never throws, which is the whole contract: a call that cannot be delivered
   * is an OUTCOME the agent reads and carries on from — it still holds the data
   * and can write it into its reply — where a throw would cross the MCP
   * transport as a tool error and read to the model as its own call being
   * malformed.
   *
   * A sink that THROWS is answered with a fixed sentence and never with the
   * error: a sink persists rows and writes files, so its message routinely
   * names an absolute path (an fs `ENOENT`, the database file), and the reason
   * is handed to a model whose provider is off this machine. The detail stays
   * in the log.
   *
   * @param absent what to say when no turn is running — phrased per tool,
   *   because "nobody could record them" and "nobody could put this on screen"
   *   suggest different next moves to the agent reading it.
   * @param failure the verb phrase for the log line (`could not <failure>`)
   *   and for the fixed sentence the agent is told instead of the error.
   */
  protected async deliver<TOutcome>(
    runId: string,
    memberId: string,
    absent: string,
    failure: string,
    call: (sink: TSink) => Promise<TOutcome>,
  ): Promise<TOutcome | HostSinkUnavailable> {
    const sink = this.sinks.get(this.key(runId, memberId))?.sink;
    if (!sink) {
      return { status: 'unavailable', reason: absent };
    }
    try {
      return await call(sink);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.error(
        `run ${runId}/${memberId} could not ${failure}: ${message}`,
      );
      return failedInside(
        `this app failed internally while trying to ${failure}`,
      );
    }
  }
}
