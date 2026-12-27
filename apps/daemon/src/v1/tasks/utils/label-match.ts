/** What makes two labels one: case, spacing and a trailing plural s. */
export function labelKey(label: string): string {
  const plain = label.trim().toLowerCase().replace(/\s+/g, ' ');
  return plain.length > 3 && plain.endsWith('s') && !plain.endsWith('ss')
    ? plain.slice(0, -1)
    : plain;
}

/**
 * The labels an agent asked for, each one that matches a label already on the
 * board ({@link labelKey}) written as that label — one with instructions first,
 * else the one most cards wear — and what was taken in place of what.
 */
export function toExistingLabels(
  asked: readonly string[],
  inUse: ReadonlyMap<string, number>,
  instructed: readonly string[] = [],
): { labels: string[]; taken: { asked: string; existing: string }[] } {
  const best = new Map<string, { label: string; cards: number }>();
  for (const [label, cards] of inUse) {
    const key = labelKey(label);
    const held = best.get(key);
    if (held === undefined || cards > held.cards) {
      best.set(key, { label, cards });
    }
  }
  for (const label of instructed) {
    best.set(labelKey(label), { label, cards: Infinity });
  }
  const taken: { asked: string; existing: string }[] = [];
  const labels = asked.map((label) => {
    const existing = best.get(labelKey(label))?.label;
    if (
      existing === undefined ||
      existing === label ||
      instructed.includes(label)
    ) {
      return label;
    }
    taken.push({ asked: label, existing });
    return existing;
  });
  return { labels: [...new Set(labels)], taken };
}
