import { createHash } from 'node:crypto';

import type { RunPlace } from '../../projects/projects.types';
import type {
  KnowledgeAudience,
  KnowledgeHead,
  KnowledgeReferenceEffect,
} from '../knowledge.types';
import {
  GLOBAL_PLACE_KEY,
  nearestOf,
  placeKeysOf,
  placeOfKey,
} from './knowledge-text';

/**
 * Who gains and who loses a document moved from `from` to `to`, as places:
 * the runs reading `place`, less those that already read `except`. A run of
 * team T in project P reads both, so a move between the two keeps it.
 */
export function audienceChange(
  from: string,
  to: string,
): { gains: KnowledgeAudience[]; loses: KnowledgeAudience[] } {
  if (from === to) {
    return { gains: [], loses: [] };
  }
  const gained = to === GLOBAL_PLACE_KEY || from !== GLOBAL_PLACE_KEY;
  const lost = from === GLOBAL_PLACE_KEY || to !== GLOBAL_PLACE_KEY;
  return {
    gains: gained ? [{ place: to, except: overlapOf(to, from) }] : [],
    loses: lost ? [{ place: from, except: overlapOf(from, to) }] : [],
  };
}

/** The readers of `place` who also read `other`, named by `other`, or null when there are none. */
function overlapOf(place: string, other: string): string | null {
  if (other === GLOBAL_PLACE_KEY) {
    return null;
  }
  if (place === GLOBAL_PLACE_KEY) {
    return other;
  }
  const a = placeOfKey(place);
  const b = placeOfKey(other);
  if (a === null || b === null) {
    return null;
  }
  return (a.projectId === null) !== (b.projectId === null) ? other : null;
}

/**
 * Every kind of chat the places involved can tell apart: each of their
 * projects, with and without each of their teams, and neither. A chat in any
 * other project or team reads these places as one of them does.
 */
export function readerContexts(placeKeys: Iterable<string>): RunPlace[] {
  const projects = new Set<string | null>([null]);
  const teams = new Set<string | null>([null]);
  for (const key of placeKeys) {
    const place = placeOfKey(key);
    if (place?.projectId) {
      projects.add(place.projectId);
    }
    if (place?.teamSlug) {
      teams.add(place.teamSlug);
    }
  }
  return [...projects].flatMap((projectId) =>
    [...teams].map((teamSlug) => ({ projectId, teamSlug })),
  );
}

/** The places a chat must be in, every one of them, to read a text its `audience` reads; none for every chat. */
export function conditionsOf(audience: RunPlace | null): string[] {
  return audience === null
    ? []
    : placeKeysOf(audience).filter((key) => key !== GLOBAL_PLACE_KEY);
}

/** Whether a chat reads a text its `audience` reads; null is every chat. */
export function readsText(
  context: RunPlace,
  audience: RunPlace | null,
): boolean {
  return (
    audience === null ||
    ((audience.projectId === null ||
      audience.projectId === context.projectId) &&
      (audience.teamSlug === null || audience.teamSlug === context.teamSlug))
  );
}

/** The document a chat finds under `handle`, by the rule search, read and the index use. */
export function resolvedIn<T extends KnowledgeHead>(
  heads: readonly T[],
  handle: string,
  context: RunPlace,
): T | null {
  return (
    nearestOf(
      heads.filter((head) => head.handle === handle),
      placeKeysOf(context),
    )[0] ?? null
  );
}

/**
 * What a move does to one text naming `handle`, chat by chat over `readers`:
 * for each effect, whether all those chats or only some take it.
 */
export function referenceEffects(
  readers: readonly RunPlace[],
  handle: string,
  documentId: string,
  before: readonly KnowledgeHead[],
  after: readonly KnowledgeHead[],
): { effect: KnowledgeReferenceEffect; reach: 'some' | 'all' }[] {
  const counts = new Map<KnowledgeReferenceEffect, number>();
  for (const context of readers) {
    const was = resolvedIn(before, handle, context)?.id ?? null;
    const now = resolvedIn(after, handle, context)?.id ?? null;
    const effect: KnowledgeReferenceEffect | null =
      was === documentId && now !== documentId
        ? now === null
          ? 'loses'
          : 'redirects'
        : was !== null && was !== documentId && now === documentId
          ? 'captures'
          : null;
    if (effect !== null) {
      counts.set(effect, (counts.get(effect) ?? 0) + 1);
    }
  }
  return [...counts].map(([effect, count]) => ({
    effect,
    reach: count === readers.length ? 'all' : 'some',
  }));
}

/**
 * One token for the state and the consequences the user approved: a step sent
 * with it is taken only while the same parts still hold.
 */
export function consentToken(parts: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(parts))
    .digest('hex')
    .slice(0, 40);
}

/** Whether `text` names `handle` as a whole word. */
export function mentionsHandle(text: string, handle: string): boolean {
  const escaped = handle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `(?<![\\p{L}\\p{N}_-])${escaped}(?![\\p{L}\\p{N}_-])`,
    'u',
  ).test(text);
}
