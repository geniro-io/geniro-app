import type { ReadingPlace } from './reading-anchor';

const MAX_PLACES = 200;

/** Where the reader last stood in each thread this window showed: a row, or null at the tail. */
const places = new Map<string, ReadingPlace | null>();

export function keepReadingPlace(
  runId: string,
  place: ReadingPlace | null,
): void {
  places.delete(runId);
  places.set(runId, place);
  while (places.size > MAX_PLACES) {
    const oldest = places.keys().next().value;
    if (oldest === undefined) {
      break;
    }
    places.delete(oldest);
  }
}

export function forgetReadingPlaces(): void {
  places.clear();
}

/** The place kept for `runId`; undefined when this window never showed it. */
export function keptReadingPlace(
  runId: string,
): ReadingPlace | null | undefined {
  return places.get(runId);
}
