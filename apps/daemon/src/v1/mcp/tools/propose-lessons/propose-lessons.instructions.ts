import { HOST_ANALYZED_THREAD_TOOL } from '../../../agents/chat.types';
import {
  BEFORE_WRITING,
  LESSON_WRITES,
} from '../../../agents/utils/instruction-policy';
import {
  LESSONS_PER_REFLECTION_MAX,
  type ProposeLessonsCall,
} from '../../../lessons/lessons.types';

const EXAMPLE: ProposeLessonsCall = {
  lessons: [
    {
      title:
        "WHEN a check fails → DON'T rerun it before changing what it covers",
      rule: 'Rerun a failing check only after changing what it exercises.',
      why: 'The same failing check was retried three times with no change.',
      signalKind: 'error_then_success',
      evidence: { seq: 42, quote: 'the exact words of that row, 8–200 long' },
      target: { kind: 'memory', scope: 'project', type: 'feedback' },
      dedup: { verdict: 'new', handle: null },
    },
  ],
};

/** The description a lessons reflection reads for `propose_lessons`. */
export function proposeLessonsInstructions(): string {
  return `File the lessons of this reflection: ${BEFORE_WRITING} Use team_instructions for shared team rules, overlay_instructions for this project’s exceptions, knowledge with place project or team for procedures. File at most ${LESSONS_PER_REFLECTION_MAX}, each passing all five gates of your method, or an empty list when none does — zero is the normal outcome. Call it once, after reading the thread with ${HOST_ANALYZED_THREAD_TOOL}. Geniro checks the proposals with a second model when configured. ${LESSON_WRITES} Every lesson's evidence quotes a row inside your stretch word for word, and geniro checks it: when the call is refused, nothing is recorded — correct what each refusal names and send the whole list again. Alongside the lessons, \`effects\` reports what memory entries your brief lists did in the stretch — followed, misled or broken — each shown by a row; they become the thread's marks on those entries. A mistake in choosing or using a tool is not a lesson: leave it out and name the tool in your reply. Not for anything but this reflection's lessons and effects.\nExample: ${JSON.stringify(EXAMPLE)}`;
}
