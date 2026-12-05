import { Injectable, Logger } from '@nestjs/common';

import {
  cliQuestionNamesPagesText,
  pagesNamedIn,
  type QuestionAttachmentFields,
  questionAttachmentsOf,
  type QuestionPage,
  type QuestionWords,
} from '../utils/question-attachments';
import { ChatArtifactsService } from './chat-artifacts.service';

/**
 * Resolves the pages a question card carries: only the ones its asking agent
 * passed with `ask_user_question`'s `artifacts`, read against the run's own
 * listing. A read that fails attaches nothing; it never refuses the question.
 */
@Injectable()
export class QuestionAttachmentsService {
  private readonly logger = new Logger(QuestionAttachmentsService.name);

  constructor(private readonly artifacts: ChatArtifactsService) {}

  /**
   * What a card's row spreads in: its attachments when it asks the user
   * `questions`, nothing for any other card.
   */
  async cardFields(
    runId: string,
    questions: unknown,
    explicit: readonly string[] = [],
  ): Promise<QuestionAttachmentFields | Record<string, never>> {
    if (!Array.isArray(questions) || questions.length === 0) {
      return {};
    }
    if (explicit.length === 0) {
      return { attachments: [] };
    }
    try {
      return questionAttachmentsOf(
        explicit,
        (await this.artifacts.read(runId)).artifacts,
      );
    } catch (err) {
      this.logger.warn(
        `run ${runId}: a question's pages could not be read — attached none: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { attachments: [] };
    }
  }

  /**
   * The run's pages a question's words name that `explicit` does not pass —
   * what its card would leave out. A read that fails names none, so it never
   * refuses the question.
   */
  async namedPagesLeftOut(
    runId: string,
    words: QuestionWords,
    explicit: readonly string[] = [],
  ): Promise<QuestionPage[]> {
    let pages: QuestionPage[];
    try {
      pages = (await this.artifacts.read(runId)).artifacts;
    } catch (err) {
      this.logger.warn(
        `run ${runId}: its pages could not be read — the question's words go unchecked: ${err instanceof Error ? err.message : String(err)}`,
      );
      return [];
    }
    return pagesNamedIn(words, pages).filter(
      (page) => !explicit.includes(page.artifactId),
    );
  }

  /**
   * What a CLI's own question tool is denied with when its words name pages
   * of the run — a card it raised would show none of them — or null to raise
   * its card as usual. Only a CLI whose own tool sits beside geniro's
   * (`hostQuestionToolReason` null) is turned to it, and only while geniro's
   * can be called on that turn: refused otherwise, the agent could not ask.
   */
  async cliQuestionRefusal(
    runId: string,
    ask: {
      questions: QuestionWords['questions'] | undefined;
      hostQuestionToolReason: string | null;
      hostToolCallable: boolean;
    },
  ): Promise<string | null> {
    const { questions } = ask;
    if (
      ask.hostQuestionToolReason !== null ||
      !ask.hostToolCallable ||
      questions === undefined ||
      questions.length === 0
    ) {
      return null;
    }
    const leftOut = await this.namedPagesLeftOut(runId, { questions });
    return leftOut.length === 0 ? null : cliQuestionNamesPagesText(leftOut);
  }

  /** The ids among `ids` that name no page of the run, and the ids it did publish. */
  async unknownPages(
    runId: string,
    ids: readonly string[],
  ): Promise<{ unknown: string[]; published: string[] }> {
    let published: string[];
    try {
      published = (await this.artifacts.read(runId)).artifacts.map(
        (page) => page.artifactId,
      );
    } catch (err) {
      this.logger.warn(
        `run ${runId}: its pages could not be read — the question's page ids go unchecked: ${err instanceof Error ? err.message : String(err)}`,
      );
      return { unknown: [], published: [] };
    }
    return {
      unknown: ids.filter((id) => !published.includes(id)),
      published,
    };
  }
}
