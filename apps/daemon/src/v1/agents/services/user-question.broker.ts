import { Injectable } from '@nestjs/common';

import type {
  HostQuestion,
  HostQuestionOutcome,
  RowOrigin,
} from '../chat.types';
import { StandingQuestions } from '../utils/standing-questions';
import { HostSinkBroker } from './host-sink.broker';

/** How long after an answer the same words get it again instead of a card. */
export const REPEAT_ANSWER_MS = 2 * 60_000;

/** Markdown, or a bare picture path, which a card draws as a picture too. */
const PICTURE = /!\[|\.(?:png|jpe?g|gif|webp)\b/i;

interface DeliveredAnswer {
  answer: string;
  at: number;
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
   * the value), so the same words asked again soon are answered from it.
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
    const earlier =
      asker && key !== null ? this.delivered.get(asker)?.get(key) : undefined;
    if (earlier !== undefined) {
      const repeatedAfterMs = Date.now() - earlier.at;
      if (repeatedAfterMs < REPEAT_ANSWER_MS) {
        return {
          status: 'answered',
          answer: earlier.answer,
          repeatedAfterMs,
        };
      }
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
      answers.set(key, { answer: outcome.answer, at: Date.now() });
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
  const words = StandingQuestions.keyFor(title, questions);
  return artifacts.length > 0 || PICTURE.test(words) ? null : words;
}
