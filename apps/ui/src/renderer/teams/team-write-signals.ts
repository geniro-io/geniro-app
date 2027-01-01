import { createLiveValue } from '../components/live-value';

/** Moves on every team-library write: this window's own, each `teams_changed` the daemon announces, and every reconnect, which may follow a missed one (`App`). */
export const teamLibraryWrites = createLiveValue(0);

export function announceTeamsChanged(): void {
  teamLibraryWrites.set((count) => count + 1);
}
