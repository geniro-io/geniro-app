import { Injectable } from '@nestjs/common';

import type {
  HostQuestion,
  HostQuestionOutcome,
  RowOrigin,
} from '../chat.types';
import { StandingQuestions } from '../utils/standing-questions';
import { HostSinkBroker, type HostSinkOptions } from './host-sink.broker';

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
  /** Whether Stop reached this asker since; read again before a card goes up. */
  stopped?: () => boolean,
) => Promise<HostQuestionOutcome>;

export const ASKED_AFTER_STOP: HostQuestionOutcome = {
  status: 'unavailable',
  reason: 'the user pressed Stop',
};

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

  /** The user pressed Stop: no turn standing now may put a question up. */
  stopAsking(runId: string): void {
    for (const asker of this.sinksOfRun(runId)) {
      this.forget(asker);
      const memory = this.memories.get(asker);
      if (memory) {
        memory.stopped = true;
      }
    }
  }

  /** Whether Stop was pressed at the turn this member is asking from. */
  stopped(runId: string, memberId: string): boolean {
    const asker = this.sinkOf(runId, memberId);
    return asker !== undefined && this.memories.get(asker)?.stopped === true;
  }

  private forget(asker: HostQuestionAsker | undefined): void {
    const memory = asker && this.memories.get(asker);
    if (memory) {
      memory.answered.clear();
      memory.forgot += 1;
    }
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
  ): Promise<HostQuestionOutcome> {
    const asker = this.sinkOf(runId, memberId);
    const memory = asker && this.memories.get(asker);
    if (memory?.stopped) {
      return ASKED_AFTER_STOP;
    }
    const key = repeatKey(title, questions, artifacts);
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
      'no turn is running that could put this question on screen',
      'ask the user',
      (sink) =>
        sink(
          questions,
          title,
          signal,
          artifacts,
          origin,
          () => memory?.stopped === true,
        ),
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

/** Null for a question with pages or a picture: they can change under the same words. */
function repeatKey(
  title: string | null,
  questions: HostQuestion[],
  artifacts: readonly string[],
): string | null {
  return artifacts.length > 0 || questions.some((q) => PICTURE.test(q.question))
    ? null
    : StandingQuestions.keyFor(title, questions);
}
