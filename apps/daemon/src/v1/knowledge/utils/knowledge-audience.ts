import type { RunPlace } from '../../projects/projects.types';
import type {
  KnowledgeAudience,
  KnowledgeReach,
  KnowledgeReferenceSource,
} from '../knowledge.types';
import { GLOBAL_PLACE_KEY, placeOfKey } from './knowledge-text';

const REACH_RANK: Readonly<Record<KnowledgeReach, number>> = {
  none: 0,
  some: 1,
  all: 2,
};

/**
 * How many of the runs `audience` stands for read a document filed under
 * `placeKey`: all of them, some (those that also work in its team or
 * project), or none. A run reads Global, its own team and its own project.
 */
export function reachOf(audience: RunPlace, placeKey: string): KnowledgeReach {
  const place = placeOfKey(placeKey);
  if (place === null) {
    return 'none';
  }
  const wanted = place.projectId ?? place.teamSlug;
  if (wanted === null) {
    return 'all';
  }
  const held =
    place.projectId !== null ? audience.projectId : audience.teamSlug;
  if (held === null) {
    return 'some';
  }
  return held === wanted ? 'all' : 'none';
}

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

/** Whether a move gives a document to readers who did not have it. */
export function widensAccess(from: string, to: string): boolean {
  return audienceChange(from, to).gains.length > 0;
}

/**
 * Whether a reference from readers `audience` stops reaching the document
 * (or reaches fewer of them) once it is filed under `to` with `handle`.
 */
export function referenceLoss(
  source: Pick<KnowledgeReferenceSource, 'audience' | 'handle'>,
  from: { placeKey: string; handle: string },
  to: { placeKey: string; handle: string },
): { before: KnowledgeReach; after: KnowledgeReach } | null {
  const before = reachOf(source.audience, from.placeKey);
  const after =
    to.handle === source.handle
      ? reachOf(source.audience, to.placeKey)
      : 'none';
  return REACH_RANK[after] < REACH_RANK[before] ? { before, after } : null;
}

/** Whether `text` names `handle` as a whole word. */
export function mentionsHandle(text: string, handle: string): boolean {
  const escaped = handle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `(?<![\\p{L}\\p{N}_-])${escaped}(?![\\p{L}\\p{N}_-])`,
    'u',
  ).test(text);
}
