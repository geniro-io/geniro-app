import type { ProposeLessonsCall } from '../lessons.types';

/**
 * The one example of a `propose_lessons` call every prompt shows, typed by the
 * schema the tool reads its arguments with, so a field the schema adds, drops
 * or renames stops it compiling, and checked against that schema in a spec.
 */
export const PROPOSE_LESSONS_EXAMPLE: ProposeLessonsCall = {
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
