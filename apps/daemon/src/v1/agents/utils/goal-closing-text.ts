import { GoalClosingStatusSchema } from '../chat.types';

/** The statuses a goal closes with, worded as the preamble and `execute`'s catalog both name them. */
export function goalClosingStatusesText(): string {
  const statuses = GoalClosingStatusSchema.options.map(
    (status) => `"${status}"`,
  );
  return `${statuses.slice(0, -1).join(', ')} or ${statuses.at(-1)}`;
}
