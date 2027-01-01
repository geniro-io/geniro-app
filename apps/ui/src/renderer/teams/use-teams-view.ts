import { useDeviceView } from '../components/use-device-view';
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

function viewOf({
  grouping,
  ordering,
  needsSetup,
  folded,
}: Partial<Record<keyof TeamsView, unknown>>): TeamsView {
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
  return useDeviceView(KEY, viewOf);
}
