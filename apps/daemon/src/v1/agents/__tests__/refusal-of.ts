import { BadRequestException, NotFoundException } from '@packages/common';

/** The refusal code a read throws, or null when it does not refuse. */
export function refusalOf(read: () => unknown): string | null {
  try {
    read();
    return null;
  } catch (error) {
    if (
      error instanceof BadRequestException ||
      error instanceof NotFoundException
    ) {
      return error.errorCode;
    }
    throw error;
  }
}
