import { useState } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';

const KEY = 'geniro:knowledge-view';

export const KNOWLEDGE_GROUPINGS = {
  place: 'Who can read it',
  read: 'Last read',
  none: 'No grouping',
} as const;
export type KnowledgeGrouping = keyof typeof KNOWLEDGE_GROUPINGS;

export const KNOWLEDGE_ORDERINGS = {
  name: 'Name',
  read: 'Last read',
  changed: 'Last changed',
} as const;
export type KnowledgeOrdering = keyof typeof KNOWLEDGE_ORDERINGS;

/** What a row says beside the title. */
export const KNOWLEDGE_PROPERTIES = {
  when: 'When to read',
  listed: 'In every chat',
  read: 'Last read',
  changed: 'Changed',
  size: 'Size',
} as const;
export type KnowledgeProperty = keyof typeof KNOWLEDGE_PROPERTIES;

/** How the list of documents is drawn on this device. */
export interface KnowledgeView {
  grouping: KnowledgeGrouping;
  ordering: KnowledgeOrdering;
  hidden: readonly KnowledgeProperty[];
}

export const DEFAULT_KNOWLEDGE_VIEW: KnowledgeView = {
  grouping: 'place',
  ordering: 'name',
  hidden: ['changed', 'size'],
};

export function isDefaultKnowledgeView(view: KnowledgeView): boolean {
  const { grouping, ordering, hidden } = DEFAULT_KNOWLEDGE_VIEW;
  return (
    view.grouping === grouping &&
    view.ordering === ordering &&
    view.hidden.length === hidden.length &&
    hidden.every((property) => view.hidden.includes(property))
  );
}

const isIn = <T extends string>(
  names: Readonly<Record<T, string>>,
  value: unknown,
): value is T => typeof value === 'string' && Object.hasOwn(names, value);

function keptView(): KnowledgeView {
  let kept: Partial<Record<keyof KnowledgeView, unknown>> = {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    kept = typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    localStorage.removeItem(KEY);
  }
  const { grouping, ordering, hidden } = kept;
  return {
    grouping: isIn(KNOWLEDGE_GROUPINGS, grouping)
      ? grouping
      : DEFAULT_KNOWLEDGE_VIEW.grouping,
    ordering: isIn(KNOWLEDGE_ORDERINGS, ordering)
      ? ordering
      : DEFAULT_KNOWLEDGE_VIEW.ordering,
    hidden: Array.isArray(hidden)
      ? hidden.filter((property) => isIn(KNOWLEDGE_PROPERTIES, property))
      : DEFAULT_KNOWLEDGE_VIEW.hidden,
  };
}

export function useKnowledgeView(): [
  KnowledgeView,
  (change: Partial<KnowledgeView>) => void,
] {
  const [view, setView] = useState(keptView);
  const change = useLatestCallback(
    (next: Partial<KnowledgeView>): void => {
      const changed = { ...view, ...next };
      setView(changed);
      localStorage.setItem(KEY, JSON.stringify(changed));
    },
    [view],
  );
  return [view, change];
}
