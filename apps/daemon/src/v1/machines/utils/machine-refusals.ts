/** Why a start on a machine was refused for good: the same start asked again is refused again. */
export const MACHINE_PLACE_REFUSALS: ReadonlySet<string> = new Set([
  'MACHINE_REMOVED',
  'MACHINE_NO_REPOSITORY',
  'MACHINE_NO_BRANCH',
  'MACHINE_BRANCH_NOT_PUSHED',
  'MACHINE_CLI_MISSING',
  'MACHINE_REFUSED',
]);
