import { dirname } from 'node:path';

import { BadRequestException, ConflictException } from '@packages/common';

import { fsErrorCode } from '../../agents/utils/fs-error-code';

const NOT_WRITABLE = new Set(['EACCES', 'EPERM', 'EROFS']);

function pathOf(error: unknown): string | null {
  return typeof error === 'object' &&
    error !== null &&
    'path' in error &&
    typeof error.path === 'string'
    ? error.path
    : null;
}

/**
 * Why one server's move did not land, in words a person can act on; null for
 * an error the move cannot explain, which is thrown on.
 */
export function moveProblemOf(error: unknown): string | null {
  if (
    error instanceof BadRequestException ||
    error instanceof ConflictException
  ) {
    return error.message;
  }
  const code = fsErrorCode(error);
  if (NOT_WRITABLE.has(code)) {
    const path = pathOf(error);
    return path === null
      ? 'Geniro is not allowed to write its server list. Check its data folder’s permissions, then try again.'
      : `Geniro is not allowed to write to ${dirname(path)}. Check that folder’s permissions, then try again.`;
  }
  if (code === 'ENOSPC') {
    return 'The disk is full, so Geniro could not save it. Free some space, then try again.';
  }
  return null;
}
