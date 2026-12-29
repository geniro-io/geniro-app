import { MACHINE_LOCATION_PREFIX } from '../machines.types';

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

/** Whether the run works on another machine, so this Geniro only keeps a copy of it. */
export function isMachineRun(run: { location?: string | null }): boolean {
  return machineIdOf(run.location) !== null;
}
