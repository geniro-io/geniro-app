import { ConflictException } from '@packages/common';

/**
 * The sentence a queued message shows while the run cannot take it yet: what
 * is in the way, then when the message goes out. Every refusal the renderer
 * queues on is worded here, so none ends mid-phrase.
 */
export function queuedBehind(why: string): string {
  return `${why} — your message goes out as soon as that is done`;
}

/** The `RUN_BUSY` a send is refused with while `why`: the renderer keeps it queued and drains it when a turn settles. */
export function runBusy(why: string): ConflictException {
  return new ConflictException('RUN_BUSY', queuedBehind(why));
}
