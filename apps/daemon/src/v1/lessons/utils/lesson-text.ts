import { overLimit } from '../../../utils/over-limit';
import { hasHiddenText } from '../../agents/utils/hidden-text';
import { redactSecrets } from '../../diagnostics/utils/redact';
import {
  LESSON_RULE_MAX_CHARS,
  LESSON_TITLE_MAX_CHARS,
  LESSON_WHY_MAX_CHARS,
} from '../lessons.types';

export interface LessonTextProblem {
  code: 'TOO_LONG' | 'HIDDEN_TEXT' | 'CONTAINS_SECRET';
  reason: string;
}

/**
 * What a lesson's own words can be refused for. A field that is not text is
 * skipped, so it judges what it can read of a lesson the schema refused.
 */
export function lessonTextProblems(lesson: {
  title?: unknown;
  rule?: unknown;
  why?: unknown;
  evidence?: unknown;
}): LessonTextProblem[] {
  const problems: LessonTextProblem[] = [];
  const texts = [
    ['title', lesson.title, LESSON_TITLE_MAX_CHARS],
    ['rule', lesson.rule, LESSON_RULE_MAX_CHARS],
    ['why', lesson.why, LESSON_WHY_MAX_CHARS],
  ] as const;
  for (const [field, text, max] of texts) {
    const chars = typeof text === 'string' ? [...text.trim()].length : 0;
    if (chars > max) {
      problems.push({
        code: 'TOO_LONG',
        reason: overLimit(field, chars, max),
      });
    }
  }
  const written = texts
    .map(([, text]) => text)
    .filter((text) => typeof text === 'string');
  if (written.some((text) => hasHiddenText(text, false))) {
    problems.push({
      code: 'HIDDEN_TEXT',
      reason:
        'it holds invisible or format characters — write the lesson in plain visible text',
    });
  }
  const quote = (lesson.evidence as { quote?: unknown } | null | undefined)
    ?.quote;
  if (
    [...written, ...(typeof quote === 'string' ? [quote] : [])].some(
      (text) => redactSecrets(text) !== text,
    )
  ) {
    problems.push({
      code: 'CONTAINS_SECRET',
      reason:
        'it contains a secret geniro knows about — write the lesson and quote without it',
    });
  }
  return problems;
}
