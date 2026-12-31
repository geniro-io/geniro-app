import { AnalysisBroker } from '../../../agents/services/analysis.broker';
import { CommandCenterBroker } from '../../../agents/services/command-center.broker';
import { ProjectChatBroker } from '../../../agents/services/project-chat.broker';
import { TeamBuilderBroker } from '../../../agents/services/team-builder.broker';
import { TeamProposalBroker } from '../../../agents/services/team-proposal.broker';
import type {
  KnowledgeCallScope,
  KnowledgeDocumentDto,
  KnowledgeHeadDto,
} from '../../../knowledge/knowledge.types';
import type { McpCallContext } from '../../mcp.types';
import type { KnowledgeToolGates } from '../knowledge-mcp-tool';

export const AGENT_SCOPE: KnowledgeCallScope = {
  place: { projectId: 'p1', teamSlug: null },
  actor: {
    kind: 'agent',
    runId: 'run-1',
    memberId: 'senior',
    agentKind: 'claude',
    model: 'opus',
  },
};

export const CALL: McpCallContext = {
  runId: 'run-1',
  memberId: 'senior',
  conversationId: null,
  caller: 'senior',
  requestId: 1,
  remote: false,
  whileCancellable: (call) => call(new AbortController().signal),
};

/** The gates of a caller that may name no place: a team's member, say. */
export function ownPlacesOnly(): KnowledgeToolGates {
  return {
    teamGate: new TeamProposalBroker(),
    analysis: new AnalysisBroker(),
    teamBuilders: new TeamBuilderBroker(),
    projectChats: new ProjectChatBroker(),
    commandCenters: new CommandCenterBroker(),
  };
}

/** The gates of {@link CALL}'s turn when it is the user's ordinary chat. */
export function ordinaryChat(): KnowledgeToolGates {
  const gates = ownPlacesOnly();
  gates.teamGate.register(CALL.runId, CALL.memberId, {
    runId: CALL.runId,
    runTeam: 'start',
    namesTeams: true,
  });
  return gates;
}

/** The gates of {@link CALL}'s turn when it is a project's own chat. */
export function projectChat(): KnowledgeToolGates {
  const gates = ownPlacesOnly();
  gates.projectChats.register(CALL.runId, CALL.memberId, { projectId: 'p1' });
  return gates;
}

export function headOf(over: Partial<KnowledgeHeadDto> = {}): KnowledgeHeadDto {
  return {
    id: '5c6d7e8f-0000-4000-8000-000000000001',
    handle: 'release-checklist',
    place: 'project:p1',
    projectId: 'p1',
    teamSlug: null,
    title: 'Release checklist',
    whenToRead: 'Cutting a release.',
    bodyBytes: 2048,
    status: 'active',
    rev: 7,
    pending: 0,
    proposal: null,
    source: { actor: 'user', runId: null, agentKind: null, model: null },
    createdAt: '2026-10-01T00:00:00.000Z',
    updatedAt: '2026-10-02T00:00:00.000Z',
    lastReadAt: null,
    approvedAt: '2026-10-02T00:00:00.000Z',
    listed: true,
    ...over,
  };
}

export function documentOf(
  over: Partial<KnowledgeDocumentDto> = {},
): KnowledgeDocumentDto {
  return { ...headOf(), body: 'Tag after CI.', ...over };
}
