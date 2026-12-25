import type { FailureGroup } from './failure-groups';
import type { FailureRetry } from './failure-retry';

/** Whether a text names a tool by its bare name, as a word. */
export function namesTool(text: string, tool: string): boolean {
  return new RegExp(
    `(?:^|[^\\w]|__)${tool.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`,
    'i',
  ).test(text);
}

/** How a failed call's retry left part of it undone, in words. */
export function undoneBy(retry: FailureRetry | null): string {
  return retry === null
    ? 'was not made again in its turn'
    : `was made again at seq ${retry.seq} without ${retry.dropped.join(', ')}`;
}

/**
 * Of failure groups, each failed call of one server's tools (by `prefix`, its
 * script wrapper `wrapper` left out) whose retry never came or dropped input
 * keys — a part a refusal left undone — oldest first. An example whose retry
 * was not read is left out: nothing is known of it.
 */
export function undoneFailuresOf(
  groups: readonly FailureGroup[],
  prefix: string,
  wrapper: string,
): { tool: string; seq: number; retry: FailureRetry | null }[] {
  return groups
    .filter(
      (group) =>
        !('rootTool' in group) &&
        group.tool.startsWith(prefix) &&
        group.tool !== `${prefix}${wrapper}`,
    )
    .flatMap((group) =>
      group.examples.flatMap((example) =>
        example.retry === undefined ||
        (example.retry !== null && example.retry.dropped.length === 0)
          ? []
          : [
              {
                tool: group.tool.slice(prefix.length),
                seq: example.seq,
                retry: example.retry,
              },
            ],
      ),
    )
    .sort((a, b) => a.seq - b.seq);
}
