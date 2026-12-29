import { formatRelativeTime } from './relative-time';
import { useMinuteNow } from './use-minute-clock';

/** How long ago `at` was, in words that move with the screen's minute whatever drew them. */
export function RelativeAge({
  at,
  words = formatRelativeTime,
}: {
  at: string;
  words?: (iso: string, now: number) => string;
}): string {
  return words(at, useMinuteNow());
}
