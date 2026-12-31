import { MACHINE_LOCATION_PREFIX, THIS_MAC_PLACE } from '../machines.types';

export function machineLocation(machineId: string): string {
  return `${MACHINE_LOCATION_PREFIX}${machineId}`;
}

/** The machine `location` names; null for this Mac. */
export function machineIdOf(
  location: string | null | undefined,
): string | null {
  return location?.startsWith(MACHINE_LOCATION_PREFIX) === true
    ? location.slice(MACHINE_LOCATION_PREFIX.length)
    : null;
}

/** A stored place as a start takes it: undefined says nothing, null is this Mac. */
export function namedPlace(
  place: string | null | undefined,
): string | null | undefined {
  if (place === null || place === undefined) {
    return undefined;
  }
  return place === THIS_MAC_PLACE ? null : place;
}

/** Whether the run works on another machine, so this Geniro only keeps a copy of it. */
export function isMachineRun(run: { location?: string | null }): boolean {
  return machineIdOf(run.location) !== null;
}
