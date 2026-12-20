import {
  HOST_CHECK_LESSONS_TOOL,
  HOST_LESSONS_TOOL,
  HOST_RECORD_OUTCOME_TOOL,
} from '../chat.types';

export type LessonsLane = 'lessons' | 'lessons_check';

export type AnswerLane =
  'user' | 'call' | 'call_without_tools' | LessonsLane | 'none';

const LESSONS_RECEIPTS: Record<LessonsLane, string> = {
  lessons: HOST_LESSONS_TOOL,
  lessons_check: HOST_CHECK_LESSONS_TOOL,
};

export function answerLaneNote(
  lane: 'call' | 'call_without_tools' | LessonsLane,
): string {
  return lane === 'call' || lane === 'call_without_tools'
    ? 'Return your report to the caller. Do not mark a user answer.'
    : `After a successful \`${LESSONS_RECEIPTS[lane]}\` receipt, end with the required short reply; do not call \`${HOST_RECORD_OUTCOME_TOOL}\`.`;
}

/** A call reports to its caller even where no tools were delivered, since its sentence names none; without them the tools section has no `record_outcome` line to offer. */
export function answerLaneOf(
  turn: { answeringACall: boolean; lessons?: LessonsLane },
  toolsDelivered: boolean,
): AnswerLane {
  if (turn.answeringACall) {
    return toolsDelivered ? 'call' : 'call_without_tools';
  }
  return toolsDelivered ? (turn.lessons ?? 'user') : 'none';
}
