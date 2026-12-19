import {
  HOST_CHECK_LESSONS_TOOL,
  HOST_LESSONS_TOOL,
  HOST_RECORD_OUTCOME_TOOL,
} from '../chat.types';

/** The hidden chats of a lessons reflection and of its check, which end with a short reply of their own. */
export type LessonsLane = 'lessons' | 'lessons_check';

/**
 * Where a turn's reply goes, which decides what its instructions say of
 * marking the answer: to the user (the recipe), to the agent that called it,
 * or to a lessons run's own short reply.
 */
export type AnswerLane = 'user' | 'call' | LessonsLane;

const LESSONS_RECEIPTS: Record<LessonsLane, string> = {
  lessons: HOST_LESSONS_TOOL,
  lessons_check: HOST_CHECK_LESSONS_TOOL,
};

/** What the instructions of a turn that is not answering the user say instead of the recipe. */
export function answerLaneNote(lane: 'call' | LessonsLane): string {
  return lane === 'call'
    ? 'Return your report to the caller. Do not mark a user answer.'
    : `After a successful \`${LESSONS_RECEIPTS[lane]}\` receipt, end with the required short reply; do not call \`${HOST_RECORD_OUTCOME_TOOL}\`.`;
}

/** The lane one turn is in: a call answers to its caller, a hidden lessons turn ends with its reply. */
export function answerLaneOf(turn: {
  answeringACall: boolean;
  lessons?: LessonsLane;
}): AnswerLane {
  return turn.answeringACall ? 'call' : (turn.lessons ?? 'user');
}
