import { ConflictException } from '@packages/common';

/**
 * A refusal that holds for good: the run is archived, or was copied from
 * another profile, so no turn of it starts here however often it is tried.
 */
export function isInertRunRefusal(err: unknown): boolean {
  return (
    err instanceof ConflictException &&
    (err.errorCode === 'RUN_ARCHIVED' ||
      err.errorCode === 'RUN_FROM_ANOTHER_PROFILE')
  );
}
