import type { MikroORM } from '@mikro-orm/sqlite';

import { make } from '../../memory/__tests__/memory-db';
import { Project } from '../../projects/entity/project.entity';
import { Run } from '../../runs/entity/run.entity';
import type { KnowledgeConfig, KnowledgeDocumentDto } from '../knowledge.types';
import type { KnowledgeService } from '../services/knowledge.service';
import { knowledgeDb } from './knowledge-db';

/** The one team that serves both projects, and a second team that serves none. */
export const SHARED_TEAM = 'crew';
export const OTHER_TEAM = 'other-crew';

export const PROJECT_A = 'p-alpha';
export const PROJECT_B = 'p-beta';

/**
 * The runs of the world: the shared team in each project, an ordinary chat in
 * each project, a chat in no project, a chat no user started, and an
 * analysis-like chat with no team of its own.
 */
export const WORLD_RUNS = {
  teamInA: 'run-team-a',
  teamInB: 'run-team-b',
  chatInA: 'chat-a',
  chatInB: 'chat-b',
  chatNowhere: 'chat-nowhere',
  background: 'background',
} as const;

export type WorldRun = (typeof WORLD_RUNS)[keyof typeof WORLD_RUNS];

/**
 * A real knowledge store on a fresh SQLite database: two projects that both
 * run one team by default, the runs above, and nothing filed yet. Names here
 * are neutral on purpose: no spec built on it depends on a real team's name.
 */
export async function knowledgeWorld(
  options: {
    agentWrites?: KnowledgeConfig['agentWrites'];
    runs?: readonly { id: string; teamId?: string; projectId?: string }[];
  } = {},
) {
  const db = await knowledgeDb();
  const knowledge: KnowledgeService = db.service;
  const orm: MikroORM = db.orm;
  knowledge.useTeamPlace(async (slug) =>
    [SHARED_TEAM, OTHER_TEAM].includes(slug) ? slug : null,
  );
  knowledge.setConfig({
    enabled: true,
    agentWrites: options.agentWrites ?? 'direct',
  });
  const em = orm.em.fork();
  for (const id of [PROJECT_A, PROJECT_B]) {
    em.persist(
      make(Project, {
        id,
        name: id,
        folder: `/${id}`,
        teamSlug: SHARED_TEAM,
      }),
    );
  }
  for (const run of [
    { id: WORLD_RUNS.teamInA, teamId: SHARED_TEAM, projectId: PROJECT_A },
    { id: WORLD_RUNS.teamInB, teamId: SHARED_TEAM, projectId: PROJECT_B },
    { id: WORLD_RUNS.chatInA, projectId: PROJECT_A },
    { id: WORLD_RUNS.chatInB, projectId: PROJECT_B },
    { id: WORLD_RUNS.chatNowhere },
    { id: WORLD_RUNS.background, projectId: PROJECT_A },
    ...(options.runs ?? []),
  ]) {
    em.persist(
      make(Run, {
        id: run.id,
        ...(run.teamId === undefined ? {} : { teamId: run.teamId }),
        ...(run.projectId === undefined
          ? {}
          : { projectId: run.projectId, projectSource: 'card' as const }),
      }),
    );
  }
  await em.flush();

  /** Every document of every status, nearest place first by key. */
  const documents = async (): Promise<KnowledgeDocumentDto[]> => {
    const ids = new Set<string>();
    for (const status of ['active', 'waiting'] as const) {
      for (const { id } of (await knowledge.list({ limit: 100, status }))
        .documents) {
        ids.add(id);
      }
    }
    const full = await Promise.all([...ids].map((id) => knowledge.get(id)));
    return full
      .filter((document) => document !== null)
      .sort(
        (a, b) =>
          a.place.localeCompare(b.place) || a.handle.localeCompare(b.handle),
      );
  };

  return {
    orm,
    knowledge,
    documents,
    close: () => orm.close(),
  };
}
