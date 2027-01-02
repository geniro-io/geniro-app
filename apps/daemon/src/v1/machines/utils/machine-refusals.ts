import { BaseException } from '@packages/common';

/** Why a start on a machine was refused for good: the same start asked again is refused again. */
export const MACHINE_PLACE_REFUSALS: ReadonlySet<string> = new Set([
  'MACHINE_REMOVED',
  'MACHINE_CLI_MISSING',
  'MACHINE_REFUSED',
]);

/** A machine that did not answer, or is too far apart to ask: trying again later may work, so nothing counts it as a failure. */
const MACHINE_SILENT_REFUSALS: ReadonlySet<string> = new Set([
  'MACHINE_UNREACHABLE',
  'MACHINE_ANSWER_LOST',
  'MACHINE_START_UNHEARD',
  'MACHINE_NEEDS_UPDATE',
]);

export function isMachineSilence(error: unknown): boolean {
  return (
    error instanceof BaseException &&
    MACHINE_SILENT_REFUSALS.has(error.errorCode)
  );
}
