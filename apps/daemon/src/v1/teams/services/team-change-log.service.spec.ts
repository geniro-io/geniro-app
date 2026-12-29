import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { ProjectInstructionChangeDao } from '../../projects/dao/project-instruction-change.dao';
import { ProjectInstructionChange } from '../../projects/entity/project-instruction-change.entity';
import { member, teamOf } from '../__tests__/team-builders';
import { TeamChangeLogDao } from '../dao/team-change-log.dao';
import { TeamChangeLogEntry } from '../entity/team-change-log-entry.entity';
import { TeamChangeLogService } from './team-change-log.service';

const TEAM = teamOf([member('dev')]);

describe('TeamChangeLogService.idsWrittenBy (in-memory sqlite)', () => {
  let orm: MikroORM;
  let service: TeamChangeLogService;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [TeamChangeLogEntry, ProjectInstructionChange],
        ignoreUndefinedInQuery: true,
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
  });

  afterAll(async () => {
    await orm.close(true);
  });

  beforeEach(async () => {
    await orm.schema.clear();
    const em = orm.em.fork();
    service = new TeamChangeLogService(
      new TeamChangeLogDao(em),
      new ProjectInstructionChangeDao(em),
    );
  });

  async function projectChange(
    recommendationIds: string[],
    chatRunId: string,
    cardSeq: number,
    deleted = false,
  ): Promise<void> {
    await orm.em.fork().insert(
      ProjectInstructionChange,
      Object.assign(new ProjectInstructionChange(), {
        projectId: 'p1',
        changedAt: new Date(),
        field: 'instructions',
        source: 'analysis',
        next: 'Run the checks.',
        recommendationIds:
          ProjectInstructionChangeDao.idsJson(recommendationIds),
        chatRunId,
        cardSeq,
        ...(deleted ? { deletedAt: new Date() } : {}),
      }),
    );
  }

  it("reads one chat's card from the team, overlay and project logs together, and nothing else", async () => {
    await service.record({
      slug: 'dev-team',
      source: 'analysis',
      before: null,
      after: TEAM,
      recommendationIds: ['W-1'],
      chatRunId: 'analysis',
      cardSeq: 3,
    });
    await service.recordOverlay({
      slug: 'dev-team',
      child: 'dev-team-p1',
      projectId: 'p1',
      source: 'analysis',
      fromHash: null,
      toHash: 'h1',
      recommendationIds: ['O-1'],
      chatRunId: 'analysis',
      cardSeq: 3,
    });
    await projectChange(['P-1'], 'analysis', 3);
    await service.record({
      slug: 'dev-team',
      source: 'analysis',
      before: null,
      after: TEAM,
      recommendationIds: ['W-9'],
      chatRunId: 'analysis',
      cardSeq: 4,
    });
    await projectChange(['P-8'], 'other-chat', 3);
    await projectChange(['P-9'], 'analysis', 3, true);
    await service.recordOverlay({
      slug: 'dev-team',
      child: 'dev-team-p1',
      projectId: 'p1',
      source: 'analysis',
      fromHash: 'h1',
      toHash: 'h2',
      recommendationIds: ['O-9'],
      chatRunId: 'analysis',
      cardSeq: 3,
    });
    await orm.em
      .fork()
      .nativeUpdate(
        TeamChangeLogEntry,
        { recommendationIds: JSON.stringify(['O-9']) },
        { deletedAt: new Date() },
      );

    await expect(service.idsWrittenBy('analysis', 3)).resolves.toEqual(
      new Set(['W-1', 'O-1', 'P-1']),
    );
    await expect(service.idsWrittenBy('analysis', 5)).resolves.toEqual(
      new Set(),
    );
  });
});
