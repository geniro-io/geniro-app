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
 * Who gains and who loses a document, judged chat by chat: the kinds of chat
 * that read it only after the change, and only before it.
 */
export function audienceChange(
  contexts: readonly RunPlace[],
  readsBefore: (context: RunPlace) => boolean,
  readsAfter: (context: RunPlace) => boolean,
): { gains: KnowledgeAudience[]; loses: KnowledgeAudience[] } {
  return {
    gains: audiencesOf(
      contexts,
      (context) => readsAfter(context) && !readsBefore(context),
    ),
    loses: audiencesOf(
      contexts,
      (context) => readsBefore(context) && !readsAfter(context),
    ),
  };
}

/**
 * The kinds of chat `holds` picks out of `contexts` (every project with every
 * team, as {@link readerContexts} lists them), named by the places they stand
 * in, widest first: together exactly those chats, in as few names as it takes.
 */
export function audiencesOf(
  contexts: readonly RunPlace[],
  holds: (context: RunPlace) => boolean,
): KnowledgeAudience[] {
  const left = new Set(contexts.filter(holds));
  const width = ({ projectId, teamSlug }: RunPlace) =>
    Number(projectId === null) + Number(teamSlug === null);
  const audiences: KnowledgeAudience[] = [];
  for (const base of contexts.toSorted((a, b) => width(b) - width(a))) {
    if (!left.has(base)) {
      continue;
    }
    const except = new Set<string>();
    const within = contexts
      .filter((context) => context !== base && readsText(context, base))
      .toSorted((a, b) => width(b) - width(a));
    for (const context of within) {
      const apart = conditionsOf(context).filter(
        (key) => !conditionsOf(base).includes(key),
      );
      if (!holds(context) && !apart.some((key) => except.has(key))) {
        except.add(apart[0] as string);
      }
    }
    for (const context of [base, ...within]) {
      if (!conditionsOf(context).some((key) => except.has(key))) {
        left.delete(context);
      }
    }
    audiences.push({ places: conditionsOf(base), except: [...except] });
  }
  return audiences;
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

/** Every string `value` holds, each on lines of its own: serialized, a line break would stick to the word after it. */
export function textWithin(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  return typeof value === 'object' && value !== null
    ? Object.values(value).map(textWithin).join('\n')
    : '';
}

/** Whether `text` names `handle` as a whole word. */
export function mentionsHandle(text: string, handle: string): boolean {
  const escaped = handle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `(?<![\\p{L}\\p{N}_-])${escaped}(?![\\p{L}\\p{N}_-])`,
    'u',
  ).test(text);
}
