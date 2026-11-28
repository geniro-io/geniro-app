import type { Expression, ExpressionBuilder } from 'kysely';

/**
 * The typed-builder twin of `NOT_SYSTEM_ANALYSIS` (`run.dao.ts`): a run that
 * is not the system analysis. NULL-safe — `<>` alone would drop every run of
 * no purpose.
 */
export function notSystemAnalysis<DB, TB extends keyof DB>(
  eb: ExpressionBuilder<DB, TB>,
  purpose: Expression<string | null>,
) {
  return eb.or([eb(purpose, 'is', null), eb(purpose, '!=', 'system')]);
}

/**
 * The typed-builder twin of `NOT_LESSONS_REFLECTION` (`run.dao.ts`): a run
 * that is not a hidden lessons reflection or its check. NULL-safe.
 */
export function notLessonsReflection<DB, TB extends keyof DB>(
  eb: ExpressionBuilder<DB, TB>,
  purpose: Expression<string | null>,
) {
  return eb.or([
    eb(purpose, 'is', null),
    eb(purpose, 'not in', [...LESSONS_PURPOSES]),
  ]);
}

/** The purposes of the hidden lessons reflection and its check, listed and searched nowhere. */
export const LESSONS_PURPOSES = ['lessons', 'lessons_check'] as const;
