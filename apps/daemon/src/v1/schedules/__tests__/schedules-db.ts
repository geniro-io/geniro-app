import { randomUUID } from 'node:crypto';

import {
  defineConfig,
  type EntityManager,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { MachineStartDao } from '../../machines/dao/machine-start.dao';
import { MachineStartRecord } from '../../machines/entity/machine-start.entity';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import { ScheduleDao } from '../dao/schedule.dao';
import { ScheduleFireDao } from '../dao/schedule-fire.dao';
import { Schedule } from '../entity/schedule.entity';
import { ScheduleFire } from '../entity/schedule-fire.entity';
import { currentTimeZone } from '../utils/schedule-names';

/** The tables the schedules module reads, on an in-memory database with the production schema generator. */
export async function schedulesDb() {
  const orm = await MikroORM.init(
    defineConfig({
      ...GENIRO_ORM_RUNTIME,
      dbName: ':memory:',
      entities: [
        Project,
        Run,
        Item,
        Schedule,
        ScheduleFire,
        MachineStartRecord,
      ],
      ignoreUndefinedInQuery: true,
      allowGlobalContext: true,
      namingStrategy: UnderscoreNamingStrategy,
      discovery: { checkDuplicateFieldNames: false },
    }),
  );
  await orm.schema.create();
  const em: EntityManager = orm.em;
  const projectDao = new ProjectDao(em);
  const runDao = new RunDao(em);
  const itemDao = new ItemDao(em);
  const scheduleDao = new ScheduleDao(em);
  const fireDao = new ScheduleFireDao(em);
  const machineStartDao = new MachineStartDao(em);

  const seedProject = (over: Partial<Project> = {}): Promise<Project> =>
    projectDao.create({
      name: 'Board',
      folder: `/tmp/geniro-schedules-${randomUUID()}`,
      agentId: 'builder',
      ...over,
    });

  const seedSchedule = async (
    projectId: string,
    over: Partial<Schedule> = {},
  ): Promise<Schedule> => {
    const fork = em.fork();
    const row = Object.assign(new Schedule(), {
      projectId,
      name: 'Nightly',
      prompt: 'tidy the repo',
      repeatKind: 'daily',
      repeatTime: '09:00',
      nextFireZone: currentTimeZone(),
      ...over,
    });
    fork.persist(row);
    await fork.flush();
    return row;
  };

  const seedFire = async (
    scheduleId: string,
    over: Partial<ScheduleFire> = {},
  ): Promise<ScheduleFire> => {
    const fork = em.fork();
    const row = Object.assign(new ScheduleFire(), {
      scheduleId,
      dueAt: new Date(),
      state: 'done',
      ...over,
    });
    fork.persist(row);
    await fork.flush();
    return row;
  };

  const seedRun = async (id: string, over: Partial<Run> = {}): Promise<Run> => {
    const fork = em.fork();
    const run = Object.assign(new Run(), {
      id,
      status: 'completed',
      title: id,
      agentKind: 'claude',
      ...over,
    } as Run);
    fork.persist(run);
    await fork.flush();
    return run;
  };

  const seedItem = async (
    runId: string,
    seq: number,
    kind: Item['kind'],
    payload: unknown,
  ): Promise<void> => {
    const fork = em.fork();
    fork.persist(
      Object.assign(new Item(), {
        id: randomUUID(),
        runId,
        seq,
        kind,
        role: null,
        memberId: null,
        payload: JSON.stringify(payload),
        createdAt: new Date(),
      } as Item),
    );
    await fork.flush();
  };

  const firesOf = (scheduleId: string): Promise<ScheduleFire[]> =>
    em
      .fork()
      .find(
        ScheduleFire,
        { scheduleId },
        { orderBy: { createdAt: 'asc', id: 'asc' } },
      );

  const scheduleOf = (id: string): Promise<Schedule> =>
    em.fork().findOneOrFail(Schedule, { id });

  return {
    orm,
    em,
    projectDao,
    runDao,
    itemDao,
    scheduleDao,
    fireDao,
    machineStartDao,
    seedProject,
    seedSchedule,
    seedFire,
    seedRun,
    seedItem,
    firesOf,
    scheduleOf,
  };
}
