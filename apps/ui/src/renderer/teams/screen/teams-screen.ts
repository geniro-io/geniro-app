import type { DaemonHandle } from '../../../shared/contracts';
import type { DaemonClient } from '../../daemon-client';
import type { KnowledgeRequest } from '../../knowledge/Knowledge';
import type { TeamLaunch } from '../../onboarding/first-launch';
import type { TeamSection } from '../team-page';

/** A library team another screen asked to have opened, and where on its page; without a section the page shows what it would anyway. */
export interface TeamOpenRequest {
  slug: string;
  section?: TeamSection | null;
}

export interface TeamsScreenInput {
  handle: DaemonHandle | null;
  /** The live daemon socket, for following the team's builder chat and analysis. */
  client: DaemonClient | null;
  /** Whether this screen is the one on view — see the library refresh below. */
  active?: boolean;
  firstLaunch?: TeamLaunch | null;
  onFirstLaunchHandled?: () => void;
  /**
   * A library team another screen asked to have opened (a saved proposal
   * card's open button), or null. Cleared through
   * {@link onOpenRequestHandled} once honoured.
   */
  openRequest?: TeamOpenRequest | null;
  onOpenRequestHandled?: () => void;
  /** The team on show, for the way back to it. */
  onTeamShown?: (slug: string | null) => void;
  /** Opens a Settings section, for a member warning whose fix lives there. */
  onOpenSettings?: (section: 'agents') => void;
  onOpenMcpServers?: () => void;
  /** Opens a project's page, where its changes of this team are compared and edited. */
  onOpenProject?: (projectId: string) => void;
  /** Opens a chat on the Chats screen — the builder chat with `draft` in its composer, an analysis. */
  onOpenThread?: (runId: string, draft?: string) => void;
  /** Opens a saved agent on its own page. */
  onOpenAgent?: (agentId: string) => void;
  onOpenKnowledge?: (request: KnowledgeRequest) => void;
  /** Bumped by the shell when the Teams tab is pressed while it is on show. */
  homeSignal?: number;
}

/** The props with their defaults filled in, as every part of the screen reads them. */
export type TeamsScreen = Omit<
  TeamsScreenInput,
  'active' | 'firstLaunch' | 'openRequest' | 'homeSignal'
> &
  Required<
    Pick<
      TeamsScreenInput,
      'active' | 'firstLaunch' | 'openRequest' | 'homeSignal'
    >
  >;
