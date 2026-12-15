import { ConflictException } from '@packages/common';

export function queuedBehind(why: string): string {
  return `${why} — your message goes out as soon as that is done`;
}

export function runBusy(why: string): ConflictException {
  return new ConflictException('RUN_BUSY', queuedBehind(why));
}
