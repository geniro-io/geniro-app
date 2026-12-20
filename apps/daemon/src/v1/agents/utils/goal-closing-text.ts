import { GoalClosingStatusSchema } from '../chat.types';

export function goalClosingStatusesText(): string {
  const statuses = GoalClosingStatusSchema.options.map(
    (status) => `"${status}"`,
  );
  return `${statuses.slice(0, -1).join(', ')} or ${statuses.at(-1)}`;
}

export const GOAL_MEND_RULE =
  'on a schema error fix the call before applying it to the remaining goals';
