import { useState } from 'react';

import { useLatestCallback } from '../components/use-latest-callback';
import type { TeamsGrouping, TeamsOrdering } from './library-bands';

const KEY = 'geniro:teams-view';

export const TEAM_GROUPINGS: Readonly<Record<TeamsGrouping, string>> = {
  team: 'Team',
  project: 'Project',
  none: 'No grouping',
};

export const TEAM_ORDERINGS: Readonly<Record<TeamsOrdering, string>> = {
  changed: 'Last changed',
  name: 'Name',
};

/** How the list of teams is drawn on this device. */
export interface TeamsView {
  grouping: TeamsGrouping;
  ordering: TeamsOrdering;
  /** Only the teams something is left to set up in. */
  needsSetup: boolean;
  /** The keys of the bands whose rows are folded. */
  folded: readonly string[];
}

export const DEFAULT_TEAMS_VIEW: TeamsView = {
  grouping: 'team',
  ordering: 'changed',
  needsSetup: false,
  folded: [],
};

function keptView(): TeamsView {
  let kept: Partial<Record<keyof TeamsView, unknown>> = {};
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    kept = typeof parsed === 'object' && parsed !== null ? parsed : {};
  } catch {
    localStorage.removeItem(KEY);
  }
  const { grouping, ordering, needsSetup, folded } = kept;
  return {
    grouping: grouping === 'project' || grouping === 'none' ? grouping : 'team',
    ordering: ordering === 'name' ? 'name' : 'changed',
    needsSetup: needsSetup === true,
    folded: Array.isArray(folded)
      ? folded.filter((key): key is string => typeof key === 'string')
      : [],
  };
}

export function useTeamsView(): [
  TeamsView,
  (change: Partial<TeamsView>) => void,
] {
  const [view, setView] = useState(keptView);
  const change = useLatestCallback(
    (next: Partial<TeamsView>): void => {
      const changed = { ...view, ...next };
      setView(changed);
      localStorage.setItem(KEY, JSON.stringify(changed));
    },
    [view],
  );
  return [view, change];
}
