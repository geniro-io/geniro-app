import type { HostSinkUnavailable } from '../../../agents/services/host-sink.broker';
import { asRecord } from '../../../agents/utils/json-util';
import {
  type ProposeLessonsCall,
  ProposeLessonsCallSchema,
} from '../../../lessons/lessons.types';
import type { LessonFiled } from '../../../lessons/services/lesson-filing.service';
import { lessonTextProblems } from '../../../lessons/utils/lesson-text';
import type { ToolArgs } from '../../mcp.types';
import { readToolArgs } from '../tool-args';

/**
 * What the lessons' words are refused for too, so a call the schema refused
 * names every fix at once instead of only the first kind.
 */
function alsoRefused(args: Record<string, unknown>): string[] {
  const lessons = Array.isArray(args.lessons) ? args.lessons : [];
  return lessons.flatMap((entry, index) =>
    lessonTextProblems(asRecord(entry) ?? {}).map(
      (problem) => `- ${problem.code}: lessons[${index}]: ${problem.reason}`,
    ),
  );
}

/** A `propose_lessons` call's lessons, or why they cannot be read. */
export function readProposeLessons(
  args: Record<string, unknown>,
): ToolArgs<ProposeLessonsCall> {
  const read = readToolArgs(ProposeLessonsCallSchema.strict(), args);
  if (read.ok) {
    return read;
  }
  const also = alsoRefused(args);
  return also.length === 0
    ? read
    : {
        ok: false,
        error: `${read.error}\nNothing was recorded. Also correct these before you send the list again:\n${also.join('\n')}`,
      };
}

export function proposeLessonsResultText(
  outcome: LessonFiled | HostSinkUnavailable,
): { text: string; isError: boolean } {
  if (outcome.status === 'unavailable') {
    return {
      text: `The lessons could not be recorded (${outcome.reason}). Say them in your reply instead.`,
      isError: true,
    };
  }
  if (outcome.status === 'refused') {
    return {
      text: `Nothing was recorded. Correct these and send the whole list again:\n${outcome.problems
        .map((problem) => `- ${problem.code}: ${problem.reason}`)
        .join('\n')}`,
      isError: true,
    };
  }
  if (outcome.count === 0) {
    return {
      text: 'Recorded: no lessons from this stretch. Say in one or two sentences why none passed.',
      isError: false,
    };
  }
  const noun = outcome.count === 1 ? 'lesson' : 'lessons';
  return {
    text: `${outcome.count} ${noun} recorded; geniro files the new memory lessons and shows every lesson on the thread's card, where the rest wait for the user. Reply in one or two sentences; do not repeat them.`,
    isError: false,
  };
}
