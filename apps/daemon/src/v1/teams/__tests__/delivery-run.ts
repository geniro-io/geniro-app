import type { Run } from '../../runs/entity/run.entity';

export const TARGET = 'target';

export function runOf(extra: Partial<Run> = {}): Run {
  return {
    id: TARGET,
    title: 'Target',
    status: 'completed',
    teamId: null,
    agentKind: 'claude',
    archivedAt: null,
    projectId: null,
    cwd: '/tmp',
    createdAt: new Date(0),
    updatedAt: new Date(0),
    editsTeamSlug: null,
    editsProjectId: null,
    analysisSourceRunId: null,
    analysisTeamSlug: null,
    promptCacheExpiresAt: null,
    promptCacheTtlMs: null,
    contextTokens: null,
    contextWindowTokens: null,
    ...extra,
  } as Run;
}
