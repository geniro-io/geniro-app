import type { DaemonHandle } from '../../../shared/contracts';
import type { DaemonClient } from '../../daemon-client';
import type { KnowledgeRequest } from '../../knowledge/Knowledge';
import type { TeamLaunch } from '../../onboarding/first-launch';
import type { TeamSection } from '../team-page';

/** A team another screen asked to have opened, on the section it names or the way back left it at. */
export interface TeamOpenRequest {
  slug: string;
  section?: TeamSection | null;
  /** A link led to the section itself, so Back leads from it to the link and not to the team. */
  linked?: boolean;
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
  /** The section of it on show, for the same. */
  onSectionShown?: (section: TeamSection | null) => void;
  /** Opens a Settings section, for what is set up there: a member's agent app, Slack. */
  onOpenSettings?: (section: 'agents' | 'integrations') => void;
  onOpenSchedule?: (scheduleId: string) => void;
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
