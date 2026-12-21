import {
  MemberAssessmentSchema,
  RecommendationHotspotSchema,
  RecommendationItemSchema,
  type RecommendationsPatch,
  type RecommendationsReport,
  RecommendationsReportSchema,
} from '../chat.types';

type Entry = Record<string, unknown>;

function isEntry(value: unknown): value is Entry {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One list of a kept card with a patch's removals and merges made; a removal of what is not there is a note. */
function patchedList(
  held: unknown,
  key: string,
  noun: string,
  changes: readonly Entry[] | undefined,
  removals: readonly string[] | undefined,
  notes: string[],
): unknown {
  if (changes === undefined && removals === undefined) {
    return held;
  }
  let list: unknown[] = Array.isArray(held) ? [...(held as unknown[])] : [];
  const named = (entry: unknown, name: unknown): boolean =>
    isEntry(entry) && entry[key] === name;
  for (const name of removals ?? []) {
    if (!list.some((entry) => named(entry, name))) {
      notes.push(
        `remove names ${noun} ${name}, which is not on the card — nothing to remove`,
      );
    }
    list = list.filter((entry) => !named(entry, name));
  }
  for (const change of changes ?? []) {
    const at = list.findIndex((entry) => named(entry, change[key]));
    if (at < 0) {
      list.push(change);
    } else {
      list[at] = { ...(list[at] as Entry), ...change };
    }
  }
  return list;
}

/**
 * A kept card with a patch made in it, still unchecked, and notes on what the
 * patch named that was not there. Lists merge entry by entry, each field sent
 * replacing that field: a refusal names an entry, so its fix is that entry's
 * few fields, never the card's whole text again.
 */
export function patchedCard(
  held: Readonly<Entry>,
  patch: RecommendationsPatch,
): { card: Entry; notes: string[] } {
  const notes: string[] = [];
  // Only what the schema names: a patch cannot name a stray key to remove it.
  const summary = patch.summary ?? held.summary;
  const instructionReview = patch.instructionReview ?? held.instructionReview;
  const toolFailuresLeft = patch.toolFailuresLeft ?? held.toolFailuresLeft;
  const card: Entry = {
    ...(summary === undefined ? {} : { summary }),
    ...(instructionReview === undefined ? {} : { instructionReview }),
    ...(toolFailuresLeft === undefined ? {} : { toolFailuresLeft }),
    hotspots: patchedList(
      held.hotspots,
      'title',
      'hotspot',
      patch.hotspots,
      patch.remove?.hotspots,
      notes,
    ),
    items: patchedList(
      held.items,
      'id',
      'item',
      patch.items,
      patch.remove?.items,
      notes,
    ),
    members: patchedList(
      held.members,
      'member',
      'member',
      patch.members,
      patch.remove?.members,
      notes,
    ),
  };
  if (card.members === undefined) {
    delete card.members;
  }
  return { card, notes };
}

/** The entries of a list that read on their own, and whether every one did. */
function readableList<T>(
  value: unknown,
  schema: {
    safeParse(entry: unknown): { success: true; data: T } | { success: false };
  },
): { entries: T[]; whole: boolean } {
  if (!Array.isArray(value)) {
    return { entries: [], whole: value === undefined };
  }
  const entries: T[] = [];
  for (const entry of value) {
    const read = schema.safeParse(entry);
    if (read.success) {
      entries.push(read.data);
    }
  }
  return { entries, whole: entries.length === value.length };
}

/**
 * A card the schema refused, as far as it reads: each list keeps the entries
 * that read on their own, whatever their count, so the checks past the schema
 * can name their problems in the same refusal. `whole` is false when an entry
 * was left out. Null when nothing of it reads.
 */
export function readableEntriesOf(
  card: Readonly<Entry>,
): { report: RecommendationsReport; whole: boolean } | null {
  const summary = RecommendationsReportSchema.shape.summary.safeParse(
    card.summary,
  );
  const review = RecommendationsReportSchema.shape.instructionReview.safeParse(
    card.instructionReview,
  );
  const left = RecommendationsReportSchema.shape.toolFailuresLeft.safeParse(
    card.toolFailuresLeft,
  );
  const hotspots = readableList(card.hotspots, RecommendationHotspotSchema);
  const items = readableList(card.items, RecommendationItemSchema);
  const members = readableList(card.members, MemberAssessmentSchema);
  if (
    hotspots.entries.length === 0 &&
    items.entries.length === 0 &&
    members.entries.length === 0
  ) {
    return null;
  }
  return {
    report: {
      ...(summary.success && summary.data !== undefined
        ? { summary: summary.data }
        : {}),
      ...(review.success && review.data !== undefined
        ? { instructionReview: review.data }
        : {}),
      ...(left.success && left.data !== undefined
        ? { toolFailuresLeft: left.data }
        : {}),
      hotspots: hotspots.entries,
      items: items.entries,
      ...(card.members === undefined ? {} : { members: members.entries }),
    },
    whole:
      review.success &&
      left.success &&
      hotspots.whole &&
      items.whole &&
      members.whole,
  };
}
