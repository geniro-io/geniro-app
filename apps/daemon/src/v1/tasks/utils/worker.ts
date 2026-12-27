import type { ChatApprovalMode } from '../../agents/chat.types';
import type { AgentKind } from '../../runs/runs.types';

/** Who works a card or a schedule: a team, a saved agent, or a bare CLI with settings of its own. */
export interface WorkerFields {
  teamSlug: string | null;
  agentId: string | null;
  agentKind: AgentKind | null;
  model: string | null;
  effort: string | null;
  contextWindow: string | null;
  modelParameters: string | null;
  approval: ChatApprovalMode | null;
  configDir: string | null;
}

/**
 * Leave one worker on `row`: `named`, the one the write set. A team or a
 * saved agent brings its own model, approval and account, so a CLI's go.
 */
export function settleWorker(
  row: WorkerFields,
  named: 'teamSlug' | 'agentId' | 'agentKind',
): void {
  if (row[named] === null) {
    return;
  }
  if (named !== 'teamSlug') {
    row.teamSlug = null;
  }
  if (named !== 'agentId') {
    row.agentId = null;
  }
  if (named !== 'agentKind') {
    row.agentKind = null;
    row.model = null;
    row.effort = null;
    row.contextWindow = null;
    row.modelParameters = null;
    row.approval = null;
    row.configDir = null;
  }
}

/** The worker a create names, a team first, then a saved agent. */
export function namedWorker(input: {
  teamSlug?: string | null;
  agentId?: string | null;
  agentKind?: AgentKind | null;
}): 'teamSlug' | 'agentId' | 'agentKind' | null {
  return input.teamSlug
    ? 'teamSlug'
    : input.agentId
      ? 'agentId'
      : input.agentKind
        ? 'agentKind'
        : null;
}

/** What an epic gives its tasks: its own settings where a task names nobody, after the task and before the project. */
export function epicLevel(epic: WorkerFields | null): WorkerFields[] {
  if (epic === null) {
    return [];
  }
  const {
    teamSlug,
    agentId,
    agentKind,
    model,
    effort,
    contextWindow,
    modelParameters,
    approval,
    configDir,
  } = epic;
  return [
    {
      teamSlug,
      agentId,
      agentKind,
      model,
      effort,
      contextWindow,
      modelParameters,
      approval,
      configDir,
    },
  ];
}

/** What a project gives a card, a schedule or a thread that names nobody. */
export function projectLevel(project: {
  teamSlug: string | null;
  agentId: string | null;
}): { teamSlug: string | null; agentId: string | null } {
  return { teamSlug: project.teamSlug, agentId: project.agentId };
}
