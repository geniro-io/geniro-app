import { createLiveValue } from '../components/live-value';
import { announceTeamsChanged } from '../teams/team-write-signals';

/** Moves on every saved agent's write: this window's own, each `saved_agents_changed` the daemon announces, and every reconnect, which may follow a missed one (`App`). */
export const savedAgentWrites = createLiveValue(0);

/** A team is put together from its agents, so what shows a team reads it again too. */
export function announceSavedAgentsChanged(): void {
  savedAgentWrites.set((count) => count + 1);
  announceTeamsChanged();
}
