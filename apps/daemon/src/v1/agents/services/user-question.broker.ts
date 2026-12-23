import { Injectable } from '@nestjs/common';

import type {
  HostQuestion,
  HostQuestionOutcome,
  RowOrigin,
} from '../chat.types';
import { StandingQuestions } from '../utils/standing-questions';
import { HostSinkBroker } from './host-sink.broker';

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
  /** The run's count of `forgetAnswers` when the question was asked. */
  heardBefore: number;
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
) => Promise<HostQuestionOutcome>;

@Injectable()
export class UserQuestionBroker extends HostSinkBroker<HostQuestionAsker> {
  /** Keyed by the turn's own asker, so another turn or member never reads it. */
  private readonly delivered = new WeakMap<
    HostQuestionAsker,
    Map<string, DeliveredAnswer>
  >();
  private readonly forgotten = new Map<string, number>();

  /** The user spoke or pressed Stop: nothing the run heard before counts. */
  forgetAnswers(runId: string): void {
    this.forgotten.set(runId, (this.forgotten.get(runId) ?? 0) + 1);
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
    const key = repeatKey(title, questions, artifacts);
    const heardBefore = this.forgotten.get(runId) ?? 0;
    const earlier =
      asker && key !== null ? this.delivered.get(asker)?.get(key) : undefined;
    if (earlier !== undefined && earlier.heardBefore === heardBefore) {
      return {
        status: 'already_answered',
        earlier: { said: earlier.said, at: earlier.at },
      };
    }
    const outcome = await this.deliver(
      runId,
      memberId,
      'no turn is running that could put this question on screen',
      'ask the user',
      (sink) => sink(questions, title, signal, artifacts, origin),
    );
    if (asker && key !== null && outcome.status === 'answered') {
      const answers =
        this.delivered.get(asker) ?? new Map<string, DeliveredAnswer>();
      answers.set(key, {
        said: outcome.answer,
        at: new Date().toISOString(),
        heardBefore,
      });
      this.delivered.set(asker, answers);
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
  const shown = [
    title ?? '',
    ...questions.flatMap((q) => [
      q.question,
      q.header ?? '',
      ...q.options.flatMap((o) => [o.label, o.description ?? '']),
    ]),
  ];
  return artifacts.length > 0 || shown.some((text) => PICTURE.test(text))
    ? null
    : StandingQuestions.keyFor(title, questions);
}
