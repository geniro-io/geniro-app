import { HOST_QUESTION_TOOL } from '../../../agents/chat.types';
import type { QuestionAttachmentsService } from '../../../agents/services/question-attachments.service';
import type { UserQuestionBroker } from '../../../agents/services/user-question.broker';
import { picksOnly } from '../../../agents/utils/asked-back';
import {
  hostCardQuestions,
  hostQuestionReply,
  hostQuestionTextOverflow,
  readHostQuestions,
} from '../../../agents/utils/host-question';
import { MAX_QUESTION_ATTACHMENTS } from '../../../agents/utils/question-attachments';
import { rowOriginOf } from '../../../agents/utils/row-origin';
import { isReturnedQuestion } from '../../../agents/utils/thread-message-text';
import { callerKey } from '../../../teams/utils/caller-key';
import type {
  McpCallContext,
  McpListContext,
  McpToolResult,
} from '../../mcp.types';
import { BaseMcpTool } from '../base-mcp-tool';
import { askUserQuestionInstructions } from './ask-user-question.instructions';
import {
  ASKED_BACK_NOTE,
  earlierAnswerText,
  hostQuestionResultText,
  namedPagesLeftOutText,
  readHostQuestionTitle,
  readQuestionArtifacts,
  unknownQuestionArtifactsText,
} from './ask-user-question.reader';
import { askUserQuestionSchema } from './ask-user-question.schema';

/**
 * `ask_user_question` — put a multiple-choice question to the USER and wait for the answer.
 *
 * Asked per CONVERSATION: a team member's callee conversations each register
 * their own asker under `callerKey(member, conversation)`, which is the bare
 * member id for its own conversation and for a chat.
 */
export class AskUserQuestionTool extends BaseMcpTool {
  readonly name = HOST_QUESTION_TOOL;

  constructor(
    private readonly questions: UserQuestionBroker,
    private readonly pages?: QuestionAttachmentsService,
  ) {
    super();
  }

  protected isOffered({
    runId,
    memberId,
    conversationId,
  }: McpListContext): boolean {
    return this.questions.canAsk(runId, callerKey(memberId, conversationId));
  }

  protected instructions({ conversationId }: McpListContext): string {
    return askUserQuestionInstructions(conversationId !== null);
  }

  protected inputSchema(): Record<string, unknown> {
    return askUserQuestionSchema();
  }

  protected async run(
    args: Record<string, unknown>,
    context: McpCallContext,
  ): Promise<McpToolResult> {
    const { runId, caller } = context;
    const overflow = hostQuestionTextOverflow(args);
    if (overflow !== null) {
      return this.invalidArgs(overflow);
    }
    // Answered ahead of the call tools and in its OWN shape: the call
    // envelope is a contract between two AGENTS, and a question put to a
    // person has no status, no call_id and nothing to collect later. The
    // agent reads plain words back.
    const questions = readHostQuestions(args);
    if (questions.length === 0) {
      return this.invalidArgs(
        "'questions' must be a non-empty array, each entry carrying a 'question' string and at least one option.",
      );
    }
    const title = readHostQuestionTitle(args);
    const artifacts = readQuestionArtifacts(args);
    if (!artifacts.ok) {
      return this.invalidArgs(artifacts.error);
    }
    const calledIn = this.questions.turnOf(runId, caller);
    if (artifacts.ids.length > 0 && this.pages !== undefined) {
      const { unknown, published } = await this.pages.unknownPages(
        runId,
        artifacts.ids,
      );
      if (unknown.length > 0) {
        return this.invalidArgs(
          unknownQuestionArtifactsText(unknown, published),
        );
      }
    }
    const leftOut =
      this.pages === undefined ||
      artifacts.ids.length >= MAX_QUESTION_ATTACHMENTS
        ? []
        : await this.pages.namedPagesLeftOut(
            runId,
            { title, questions },
            artifacts.ids,
          );
    if (leftOut.length > 0) {
      return this.invalidArgs(namedPagesLeftOutText(leftOut, artifacts.ids));
    }
    const outcome = await this.waiting(context, (signal) =>
      this.questions.ask(
        runId,
        caller,
        questions,
        title,
        signal,
        artifacts.ids,
        rowOriginOf(context),
        calledIn,
        hostQuestionReply(args),
      ),
    );
    // An error on purpose: a script's call throws, so it has no value to take
    // for a new yes.
    if (outcome.status === 'already_answered') {
      return {
        content: [
          { type: 'text', text: hostQuestionResultText(outcome) },
          { type: 'text', text: earlierAnswerText(outcome.earlier) },
        ],
        isError: true,
        expected: true,
      };
    }
    // None of the other outcomes is a tool FAILURE: a dismissal and an
    // unavailable channel are both answers the agent carries on from,
    // and flagging them as errors is how a model comes to retry a
    // question the user has already declined.
    const answer = this.answerTo(outcome, hostQuestionResultText(outcome));
    return outcome.status !== 'answered' ||
      // In a call the agent that made it answers, not the user.
      context.conversationId !== null ||
      isReturnedQuestion(outcome.answer) ||
      picksOnly(outcome.answer, hostCardQuestions(questions))
      ? answer
      : {
          ...answer,
          content: [...answer.content, { type: 'text', text: ASKED_BACK_NOTE }],
        };
  }
}
