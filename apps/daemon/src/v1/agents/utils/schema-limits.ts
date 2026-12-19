import type { z } from 'zod';

import { overLimitBy } from '../../../utils/over-limit';

const UNITS: Record<string, readonly [one: string, many: string]> = {
  array: ['entry', 'entries'],
  string: ['character', 'characters'],
};

function sizeOf(origin: string, input: unknown): number | null {
  if (origin === 'array' && Array.isArray(input)) {
    return input.length;
  }
  if (origin === 'string' && typeof input === 'string') {
    return input.length;
  }
  return null;
}

/**
 * A size limit or a whole-number rule of the schema, worded with the size that
 * was sent and the limit of the field it is about, as that field's own schema
 * states it. Passed as a parse's `error`, it runs after the schema's own
 * messages, so a message the schema wrote stays as written.
 */
export function limitMessage(issue: z.core.$ZodRawIssue): string | undefined {
  if (
    issue.code === 'invalid_type' &&
    issue.expected === 'int' &&
    typeof issue.input === 'number'
  ) {
    return `${issue.input} is not a whole number`;
  }
  if (issue.code !== 'too_big' && issue.code !== 'too_small') {
    return undefined;
  }
  const big = issue.code === 'too_big';
  const limit = big ? issue.maximum : issue.minimum;
  const origin = String(issue.origin);
  const size = sizeOf(origin, issue.input);
  const unit = UNITS[origin];
  if (size !== null && unit !== undefined) {
    const held = `${size} ${size === 1 ? unit[0] : unit[1]}`;
    if (issue.exact === true) {
      return `${held}, exactly ${limit} required`;
    }
    return big
      ? overLimitBy(size, Number(limit), unit[1])
      : `${held}, at least ${limit} required`;
  }
  if (
    (origin === 'number' || origin === 'int') &&
    typeof issue.input === 'number'
  ) {
    if (issue.inclusive === false) {
      return `${issue.input} must be ${big ? 'under' : 'over'} ${limit}`;
    }
    return big
      ? `${issue.input} is over the ${limit} limit`
      : `${issue.input} is under the ${limit} minimum`;
  }
  return undefined;
}

/** Each issue of a failed parse as one line: the path to the field, then what is wrong with it. */
export function issueProblems(error: z.ZodError): string[] {
  return error.issues.map((issue) =>
    issue.path.length === 0
      ? issue.message
      : `${issue.path.join('.')}: ${issue.message}`,
  );
}

/** Every problem of one refusal, numbered when there are several. */
export function listProblems(problems: readonly string[]): string {
  return problems.length === 1
    ? problems[0]!
    : `${problems.length} problems: ${problems.map((problem, index) => `(${index + 1}) ${problem}`).join('; ')}`;
}
