import { savedAgentIdOf } from './composer-values';
import type { PlaceSelectProps } from './place-select';
import { offersPlace } from './runs-on-row';
import {
  agentAppsOf,
  targetInProject,
  type TargetLibrary,
} from './target-options';
import { usePlacing } from './use-new-chat-place';

/** `TaskDto.location` and `ScheduleTarget.location` where the user chose this Mac; null there leaves the place to who works it. */
const THIS_MAC = 'mac';

/** What a card or a schedule says of its place, and what decides while it says nothing. */
export interface NamedPlaceFacts {
  location: string | null;
  /** The place of the initiative above it. */
  epic?: string | null;
  /** Who works it. */
  target: string | null;
  project: {
    id: string | null;
    target: string | null;
    location: string | null;
  };
  library: TargetLibrary;
}

/** Where its next run goes, in the order the daemon reads (`TaskWorkplaceService.locationOf`), and what leaving it alone is called. */
export function namedPlaceOf({
  location,
  epic = null,
  target,
  project,
  library,
}: NamedPlaceFacts): {
  location: string | null;
  own: boolean;
  inherited: string;
  worker: string | null;
} {
  const worker = targetInProject(target, project.id, library, project.target);
  const agentId = worker === null ? null : savedAgentIdOf(worker);
  const agentPlace =
    library.agents.find(({ id }) => id === agentId)?.location ?? null;
  const [below, inherited] =
    epic !== null
      ? [epic, 'Same as initiative']
      : agentPlace !== null || (agentId !== null && project.location === null)
        ? [agentPlace, 'Same as agent']
        : [project.location, 'Same as project'];
  const named = location ?? below;
  return {
    location: named === THIS_MAC ? null : named,
    own: location !== null,
    inherited,
    worker,
  };
}

/** The "Runs on" of a card or a schedule; null while there is no other machine to choose. */
export function useNamedPlace(
  facts: NamedPlaceFacts,
  onChange: (location: string | null) => void,
): PlaceSelectProps | null {
  const { location, own, inherited, worker } = namedPlaceOf(facts);
  const { runsOn } = usePlacing({
    savedAgent: null,
    agents: worker === null ? [] : agentAppsOf(worker, facts.library),
    picked: location,
    onPick: (next) => onChange(next ?? THIS_MAC),
  });
  return offersPlace(runsOn)
    ? { runsOn, picked: own, own, inherited, onReset: () => onChange(null) }
    : null;
}
