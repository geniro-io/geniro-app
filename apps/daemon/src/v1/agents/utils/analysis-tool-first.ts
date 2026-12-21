import type { FailureGroup } from './failure-groups';
import type { FailureRetry } from './failure-retry';

/** Of a loaded rule's words, the share a text must hold to be about that rule. */
export const RULE_MATCH = 0.6;

/** A rule line needs at least this many words of its own to be matched at all. */
const RULE_MIN_WORDS = 4;

const STOP_WORDS = new Set([
  'about',
  'after',
  'also',
  'always',
  'before',
  'being',
  'does',
  'each',
  'every',
  'from',
  'have',
  'into',
  'just',
  'must',
  'never',
  'only',
  'other',
  'should',
  'some',
  'than',
  'that',
  'their',
  'them',
  'then',
  'there',
  'these',
  'they',
  'this',
  'those',
  'through',
  'were',
  'what',
  'when',
  'where',
  'which',
  'while',
  'will',
  'with',
  'without',
  'your',
  'yours',
]);

function stem(word: string): string {
  for (const suffix of ['ing', 'ed', 'es', 's']) {
    if (word.length - suffix.length >= 4 && word.endsWith(suffix)) {
      return word.slice(0, -suffix.length);
    }
  }
  return word;
}

/** A text's words that carry meaning: four letters or more, lower-cased and stemmed. */
export function contentWords(text: string): Set<string> {
  return new Set(
    (text.toLowerCase().match(/\p{L}{4,}/gu) ?? [])
      .filter((word) => !STOP_WORDS.has(word))
      .map(stem),
  );
}

/** The share of `rule`'s words that `text` holds. */
export function coverage(
  rule: ReadonlySet<string>,
  text: ReadonlySet<string>,
): number {
  if (rule.size === 0) {
    return 0;
  }
  let held = 0;
  for (const word of rule) {
    if (text.has(word)) {
      held += 1;
    }
  }
  return held / rule.size;
}

/** The rule lines of a run's loaded project instructions, the project's name line left out. */
export function loadedRules(instructions: string | null): string[] {
  return (instructions ?? '')
    .split('\n')
    .map((line) => line.trim().replace(/^(?:[-*•]|\d+[.)])\s+/u, ''))
    .filter(
      (line) =>
        !line.startsWith('Project:') &&
        contentWords(line).size >= RULE_MIN_WORDS,
    );
}

/** The first loaded rule a text is about, or null. */
export function ruleAbout(
  rules: readonly string[],
  text: string,
): string | null {
  const words = contentWords(text);
  return (
    rules.find((rule) => coverage(contentWords(rule), words) >= RULE_MATCH) ??
    null
  );
}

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
