import { parse } from 'yaml';

import type { RecommendationsPayload } from '../../agents/chat.types';

type RuleMoveItem = Pick<
  RecommendationsPayload['items'][number],
  'target' | 'change'
>;

/**
 * Whether the rule a project or overlay item adds stands in `place`: a
 * project item's `change` is the exact text, held in the blocks' texts; an
 * overlay item's `change` is a YAML fragment, each of whose values is held
 * by one of the overlay's values — equal for a single word, contained for
 * longer text. Spacing is compared loosely.
 */
export function ruleTextHeld(
  item: RuleMoveItem,
  place: { blocks: readonly { text: string }[] } | { overlay: unknown },
): boolean {
  const change = item.change ?? '';
  if ('blocks' in place) {
    const rule = spaced(change);
    return (
      rule !== '' &&
      spaced(place.blocks.map((block) => block.text).join('\n')).includes(rule)
    );
  }
  const wanted = yamlValuesOf(change);
  const held = valuesIn(place.overlay).map(spaced);
  return (
    wanted.length > 0 &&
    wanted.every((value) =>
      held.some((there) =>
        /\s/.test(value) ? there.includes(value) : there === value,
      ),
    )
  );
}

function yamlValuesOf(fragment: string): string[] {
  let parsed: unknown;
  try {
    parsed = parse(fragment);
  } catch {
    parsed = fragment;
  }
  return valuesIn(parsed)
    .map(spaced)
    .filter((value) => value !== '');
}

function valuesIn(value: unknown): string[] {
  if (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean'
  ) {
    return [String(value)];
  }
  if (Array.isArray(value)) {
    return value.flatMap(valuesIn);
  }
  if (value !== null && typeof value === 'object') {
    return Object.values(value).flatMap(valuesIn);
  }
  return [];
}

function spaced(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}
