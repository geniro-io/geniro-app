import { createLiveValue } from '../components/live-value';

/** Moves on every team-library write: this window's own, each `teams_changed` the daemon announces, and every reconnect, which may follow a missed one (`App`). */
export const teamLibraryWrites = createLiveValue(0);

export interface OverlaySaved {
  slug: string;
  projectId: string;
  count: number;
}

/** The project overlay this window saved last; `count` moves on every save. */
export const overlayWrites = createLiveValue<OverlaySaved | null>(null);

export function announceTeamsChanged(): void {
  teamLibraryWrites.set((count) => count + 1);
}

export function announceOverlaySaved(slug: string, projectId: string): void {
  overlayWrites.set((last) => ({
    slug,
    projectId,
    count: (last?.count ?? 0) + 1,
  }));
}
