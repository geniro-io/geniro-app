import { Injectable } from '@nestjs/common';

import type {
  HostQuestion,
  HostQuestionOutcome,
  RowOrigin,
} from '../chat.types';
import { StandingQuestions } from '../utils/standing-questions';
import {
  HostSinkBroker,
  type HostSinkOptions,
  type HostSinkUnavailable,
} from './host-sink.broker';

/**
 * A Markdown picture, or a bare path the card draws as one.
 * TWIN PARSER: `BARE_PICTURE_PATH` in
 * `apps/ui/src/renderer/chats/markdown-paths.ts`.
 */
const PICTURE =
  /!\[|(^|[\s"'«“])\/[^\s<>()[\]"'`]*?\.(?:png|jpe?g|gif|webp)(?=$|[\s.,;:!?"'»”])/im;

interface DeliveredAnswer {
  said: string;
  at: string;
}

/** What one installed asker remembers; it goes when the asker does. */
interface AskerMemory {
  answered: Map<string, DeliveredAnswer>;
  /** Counts `forgetAnswers`, so an answer still on its way is not taken back. */
  forgot: number;
  stopped: boolean;
  noteRepeat?: UserQuestionSinkOptions['noteRepeat'];
}

export interface UserQuestionSinkOptions extends HostSinkOptions {
  /** Draws a repeated question in the thread, since it raises no card. */
  noteRepeat?: (
    questions: HostQuestion[],
    origin: RowOrigin | undefined,
  ) => Promise<unknown>;
}

/**
 * Puts a host-asked question (`HOST_QUESTION_TOOL`) to the user, for any CLI:
 * the only way to ask for one whose model has no question tool, and the only
 * question that carries a published page.
 *
 * A rendezvous and nothing more — the mechanics, and why they are what they
 * are, live in {@link HostSinkBroker}. What is this tool's own: an ask PARKS.
 * The returned promise is held open by a live turn until a verdict comes back
 * from the card, which is why an entry outliving its turn would be answered
 * into nothing.
 */
export type HostQuestionAsker = (
  questions: HostQuestion[],
  title: string | null,
  signal?: AbortSignal,
  artifacts?: readonly string[],
  origin?: RowOrigin,
  /** What the agent says to a question the user answered this one with. */
  reply?: string | null,
) => Promise<HostQuestionOutcome>;

/** What a question of a stopped turn is answered with, in place of a card. */
export const ASKED_AFTER_STOP: HostSinkUnavailable = {
  status: 'unavailable',
  reason: 'the user pressed Stop',
};

const NO_TURN_ASKING =
  'no turn is running that could put this question on screen';

@Injectable()
export class UserQuestionBroker extends HostSinkBroker<HostQuestionAsker> {
  /** Keyed by the turn's own asker, so another turn or member never reads it. */
  private readonly memories = new WeakMap<HostQuestionAsker, AskerMemory>();

  override register(
    runId: string,
    memberId: string,
    sink: HostQuestionAsker,
    options: UserQuestionSinkOptions = {},
  ): () => void {
    this.memories.set(sink, {
      answered: new Map(),
      forgot: 0,
      stopped: false,
      noteRepeat: options.noteRepeat,
    });
    return super.register(runId, memberId, sink, options);
  }

  /** A message of the user's reached this member: what it heard before is over. */
  forgetAnswers(runId: string, memberId: string): void {
    this.forget(this.sinkOf(runId, memberId));
  }

  /** A question of this run went back to its asker, which may put the same one up again. */
  forgetRunAnswers(runId: string): void {
    for (const asker of this.sinksOfRun(runId)) {
      this.forget(asker);
    }
  }

  /**
   * The user pressed Stop: no turn asking now may put a question up, nor a call
   * of its that is still on its way. The next turn registers an asker of its own.
   */
  stopAsking(runId: string): void {
    for (const asker of this.sinksOfRun(runId)) {
      const memory = this.forget(asker);
      if (memory) {
        memory.stopped = true;
      }
    }
  }

  /** Whether Stop reached this asker: read again after every wait before its card goes up. */
  stopped(asker: HostQuestionAsker): boolean {
    return this.memories.get(asker)?.stopped === true;
  }

  private forget(
    asker: HostQuestionAsker | undefined,
  ): AskerMemory | undefined {
    const memory = asker && this.memories.get(asker);
    if (memory) {
      memory.answered.clear();
      memory.forgot += 1;
    }
    return memory;
  }

  /** The turn this member asks from, read before a call waits on anything. */
  turnOf(runId: string, memberId: string): HostQuestionAsker | null {
    return this.sinkOf(runId, memberId) ?? null;
  }

  /** Whether this member can currently be asked — gates the tool listing. */
  canAsk(runId: string, memberId: string): boolean {
    return this.has(runId, memberId);
  }

  /**
   * Put the question and resolve with what came back. Never throws.
   *
   * `signal` is the CALLER abandoning its own call — an agent whose MCP client
   * put a deadline on the `tools/call` and gave up on it. Optional so a caller
   * with no such signal is unchanged; a card raised without one can only ever
   * be closed by a verdict or by the turn settling.
   *
   * An answer can reach the call and still miss the model (a script that drops
   * the value), so the same words raise no second card. They are not answered
   * either: a script asking before a second action must not read a new yes.
   */
  async ask(
    runId: string,
    memberId: string,
    questions: HostQuestion[],
    title: string | null,
    signal?: AbortSignal,
    artifacts: readonly string[] = [],
    origin?: RowOrigin,
    /** {@link turnOf} as the call arrived; absent for a call that waited on nothing. */
    calledIn?: HostQuestionAsker | null,
    reply: string | null = null,
  ): Promise<HostQuestionOutcome> {
    const asker = this.sinkOf(runId, memberId);
    const askedBy = calledIn === undefined ? asker : calledIn;
    if (askedBy === null) {
      return { status: 'unavailable', reason: NO_TURN_ASKING };
    }
    if (askedBy !== undefined && this.stopped(askedBy)) {
      return ASKED_AFTER_STOP;
    }
    // A call that outlived its turn must not fill the next turn's memory.
    const memory =
      asker && (calledIn === undefined || calledIn === asker)
        ? this.memories.get(asker)
        : undefined;
    const key = repeatKey(title, questions, artifacts, reply);
    const forgot = memory?.forgot;
    const earlier = key === null ? undefined : memory?.answered.get(key);
    if (earlier !== undefined) {
      await memory?.noteRepeat?.(questions, origin)?.catch((err: unknown) => {
        this.logger.error(
          `run ${runId}/${memberId} could not note a repeated question: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
      return { status: 'already_answered', earlier };
    }
    const outcome = await this.deliver(
      runId,
      memberId,
      NO_TURN_ASKING,
      'ask the user',
      (sink) => sink(questions, title, signal, artifacts, origin, reply),
    );
    if (
      memory &&
      key !== null &&
      outcome.status === 'answered' &&
      memory.forgot === forgot
    ) {
      memory.answered.set(key, {
        said: outcome.answer,
        at: new Date().toISOString(),
      });
    }
    return outcome;
  }
}

/**
 * Null for a question with pages or a picture: they can change under the same
 * words. One asked again with a `reply` is another question: the user left the
 * first open.
 */
function repeatKey(
  title: string | null,
  questions: HostQuestion[],
  artifacts: readonly string[],
  reply: string | null,
): string | null {
  return artifacts.length > 0 || questions.some((q) => PICTURE.test(q.question))
    ? null
    : `${StandingQuestions.keyFor(title, questions)}${reply ?? ''}`;
}
