import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';

import mikroOrmConfig from '../../../db/mikro-orm.config';
import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { Run } from '../../runs/entity/run.entity';
import { ThreadMessage } from '../../runs/entity/thread-message.entity';
import { RunDao } from '../dao/run.dao';
import { ThreadMessageDao } from '../dao/thread-message.dao';
import { AgentEventBus } from '../services/agent-events.bus';
import type { AgentSessionRegistry } from '../services/agent-session.registry';
import type { RunNoticeWriter } from '../services/run-notice.writer';
import { ThreadInboxService } from '../services/thread-inbox.service';
import { returnedQuestion } from '../utils/thread-message-text';

export interface RecordedNotice {
  runId: string;
  message: string;
  caption: string;
}

export interface RecordedNote {
  key: string;
  prompt: string;
}

/** A `ThreadInboxService` over an in-memory database, with the notices and owed notes it made. */
export async function threadInboxDb() {
  const orm = await MikroORM.init(
    defineConfig({
      ...GENIRO_ORM_RUNTIME,
      dbName: ':memory:',
      entities: [ThreadMessage, Run],
      allowGlobalContext: true,
      namingStrategy: UnderscoreNamingStrategy,
      discovery: { checkDuplicateFieldNames: false },
      schemaGenerator: mikroOrmConfig.schemaGenerator,
    }),
  );
  await orm.schema.update({ safe: true });
  const em = orm.em;
  const bus = new AgentEventBus();
  const changed: string[] = [];
  bus
    .allThreadMessageChanges()
    .subscribe((change) => changed.push(change.runId));
  const notices: RecordedNotice[] = [];
  const notes: RecordedNote[] = [];
  const recordingNotices = {
    warn: async (runId: string, message: string, caption: string) => {
      notices.push({ runId, message, caption });
    },
  } as unknown as RunNoticeWriter;
  const recordingSessions = {
    readTextThrough: () => undefined,
    oweKeyNote: (key: string, prompt: string) => {
      notes.push({ key, prompt });
      return true;
    },
  } as unknown as AgentSessionRegistry;
  const restarted = (): ThreadInboxService =>
    new ThreadInboxService(
      em,
      new ThreadMessageDao(em),
      new RunDao(em),
      bus,
      recordingSessions,
      recordingNotices,
    );
  const service = restarted();
  const seedRun = async (
    id: string,
    extra: Partial<Run> = {},
  ): Promise<void> => {
    const fork = em.fork();
    fork.persist(
      Object.assign(new Run(), {
        id,
        status: 'running',
        title: id,
        ...extra,
      } as Run),
    );
    await fork.flush();
  };
  const seedMessage = async (
    extra: Partial<ThreadMessage> = {},
  ): Promise<ThreadMessage> => {
    const fork = em.fork();
    const row = Object.assign(new ThreadMessage(), {
      fromRunId: 'sender',
      fromTitle: 'Sender',
      fromMember: null,
      fromSessionKey: 'sender',
      toRunId: 'target',
      text: 'hello',
      wake: true,
      ...extra,
    } as ThreadMessage);
    fork.persist(row);
    await fork.flush();
    return row;
  };
  const rowsTo = (runId: string): Promise<ThreadMessage[]> =>
    em
      .fork()
      .find(
        ThreadMessage,
        { toRunId: runId },
        { orderBy: { createdAt: 'asc', id: 'asc' } },
      );
  return {
    orm,
    em,
    bus,
    service,
    restarted,
    changed,
    notices,
    notes,
    seedRun,
    seedMessage,
    rowsTo,
  };
}

function permissionOf(
  service: ThreadInboxService,
  seedRun: (id: string) => Promise<void>,
  words: string,
) {
  const permission = {
    from: 'this-mac',
    words,
    handle: 't1',
    givenAt: '2026-12-31T21:19:00.000Z',
    until: '2999-01-01T00:00:00.000Z',
  };
  return {
    permission,
    give: async (runId: string): Promise<void> => {
      await seedRun(runId);
      await service.accept({
        from: {
          target: 'chat',
          runId: 'manager',
          memberId: 'agent',
          conversationId: null,
          caller: 'agent',
        },
        fromMember: null,
        toRunId: runId,
        text: 'go on',
        permission,
      });
    },
    end: (runId: string) =>
      service.endPermission(runId, {
        managerRunId: 'manager',
        permission,
        ended: 'user',
      }),
  };
}

/** A mailbox that gives a thread's question back with the user's permission, and ends it. */
export async function returningMailbox(words: string) {
  const { service, seedRun } = await threadInboxDb();
  const { permission, give, end } = permissionOf(service, seedRun, words);
  // The runs under test keep a database of their own.
  const take = service.takeForTurn.bind(service);
  service.takeForTurn = (runId) => take(runId);
  return {
    service,
    end,
    /** The answer the question goes back with. */
    giveBack: async (runId: string): Promise<string> => {
      await give(runId);
      await service.permissionRead(runId);
      return returnedQuestion(permission);
    },
  };
}

/**
 * The mailbox of a thread whose first turn takes a message with the user's
 * permission. `onTaken` runs when the turn has read it and not started yet.
 */
export async function permittedMailbox(
  words: string,
  onTaken: (end: () => Promise<unknown>) => Promise<unknown>,
) {
  const { service, seedRun } = await threadInboxDb();
  const { give, end } = permissionOf(service, seedRun, words);
  const take = service.takeForTurn.bind(service);
  let isFirst = true;
  service.takeForTurn = async (runId) => {
    if (!isFirst) {
      return take(runId);
    }
    isFirst = false;
    await give(runId);
    const taken = await take(runId);
    await onTaken(() => end(runId));
    return taken;
  };
  return { service, end };
}
