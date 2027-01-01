import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import mikroOrmConfig from '../../../db/mikro-orm.config';
import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import type { GoalStatus } from '../../agents/chat.types';
import { AgentFlagDao } from '../../agents/dao/agent-flag.dao';
import { GoalDao } from '../../agents/dao/goal.dao';
import { ItemDao } from '../../agents/dao/item.dao';
import { AgentFlag } from '../../runs/entity/agent-flag.entity';
import { Goal } from '../../runs/entity/goal.entity';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import type { ItemKind } from '../../runs/runs.types';
import { readLessonSignals } from './read-lesson-signals';

const at = (minute: number) => new Date(Date.UTC(2026, 10, 1, 12, minute));

describe('readLessonSignals (in-memory sqlite)', () => {
  let orm: MikroORM;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Run, Item, Goal, AgentFlag],
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
        schemaGenerator: mikroOrmConfig.schemaGenerator,
      }),
    );
    await orm.schema.update({ safe: true });
  });

  afterAll(async () => {
    await orm.close(true);
  });

  beforeEach(async () => {
    await orm.schema.clear();
  });

  async function rows(...entries: [number, ItemKind][]): Promise<void> {
    const fork = orm.em.fork();
    for (const [seq, kind] of entries) {
      fork.create(Item, {
        runId: 'run-1',
        seq,
        kind,
        payload: '{}',
        createdAt: at(seq),
        updatedAt: at(seq),
      });
    }
    await fork.flush();
  }

  async function closedGoal(
    number: number,
    status: GoalStatus,
    closedMinute: number,
  ): Promise<void> {
    const fork = orm.em.fork();
    fork.persist(
      Object.assign(new Goal(), {
        runId: 'run-1',
        number,
        text: `goal ${number}`,
        source: 'agent',
        status,
        evidence: null,
        closedAt: at(closedMinute),
      }),
    );
    await fork.flush();
  }

  function read(afterSeq: number, maxSeq: number) {
    const em = orm.em.fork();
    return readLessonSignals(
      {
        itemDao: new ItemDao(em),
        goalDao: new GoalDao(em),
        flagDao: new AgentFlagDao(em),
      },
      'run-1',
      afterSeq,
      maxSeq,
      em,
    );
  }

  it('reads a stretch longer than a page as one, letting a waiting request run between pages', async () => {
    const em = orm.em.fork();
    await em.insertMany(
      Item,
      Array.from({ length: 1_100 }, (_, seq) =>
        em.create(Item, {
          runId: 'run-1',
          seq,
          kind: seq === 600 ? 'turn_complete' : 'tool_result',
          payload: JSON.stringify(
            seq === 10
              ? { name: 'Bash', isError: true, result: 'exit 1' }
              : { name: seq === 1_050 ? 'Bash' : 'Read', result: '' },
          ),
          createdAt: at(0),
          updatedAt: at(0),
        }),
      ),
    );
    let clock = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (clock += 60));
    let answered = false;
    const items = new ItemDao(em);
    const page = items.analysisPage.bind(items);
    const answeredBefore: boolean[] = [];
    vi.spyOn(items, 'analysisPage').mockImplementation((...args) => {
      answeredBefore.push(answered);
      return page(...args);
    });
    setImmediate(() => {
      answered = true;
    });

    const signals = await readLessonSignals(
      {
        itemDao: items,
        goalDao: new GoalDao(em),
        flagDao: new AgentFlagDao(em),
      },
      'run-1',
      -1,
      1_099,
      em,
    );
    vi.restoreAllMocks();

    expect(signals).toEqual([
      { kind: 'error_then_success', seq: 10, excerpt: 'Bash: exit 1' },
    ]);
    expect(answeredBefore).toEqual([false, true, true]);
  });

  async function said(
    seq: number,
    text: string,
    extra: Record<string, unknown> = {},
    inCall = '',
  ): Promise<void> {
    const fork = orm.em.fork();
    fork.create(Item, {
      runId: 'run-1',
      seq,
      kind: 'message',
      role: 'user',
      inCall,
      payload: JSON.stringify({ text, ...extra }),
      createdAt: at(seq),
      updatedAt: at(seq),
    });
    await fork.flush();
  }

  async function flagged(
    seq: number,
    cost: 'work' | 'disagreement',
    callId: string | null = null,
  ): Promise<void> {
    const fork = orm.em.fork();
    fork.persist(
      Object.assign(new AgentFlag(), {
        handle: `F-${String(seq).padStart(6, '0')}`,
        runId: 'run-1',
        seq,
        occurredAt: at(seq),
        callId,
        runKind: 'chat',
        cost,
        category: 'agent',
        summary: `flag at ${seq}`,
      }),
    );
    await fork.flush();
  }

  it('points a flagged disagreement at the user’s own message, not at the row that was newest when the agent flagged it', async () => {
    await said(2, 'верни старый макет');
    await rows([3, 'tool_call'], [4, 'tool_result'], [5, 'tool_call']);
    await said(6, 'thanks');
    await flagged(5, 'disagreement');

    expect(await read(-1, 6)).toEqual([
      { kind: 'user_correction', seq: 2, excerpt: 'верни старый макет' },
    ]);
  });

  it('passes over a row Geniro wrote for a pressed card and words typed to another call', async () => {
    await said(2, 'put the old layout back');
    await said(3, 'The user pressed Approve', { byGeniro: true });
    await said(4, 'typed to another agent', {}, 'call-9');
    await flagged(5, 'disagreement');
    await said(6, 'typed to this agent', {}, 'call-2');
    await flagged(7, 'disagreement', 'call-2');

    expect(await read(-1, 7)).toEqual([
      { kind: 'user_correction', seq: 2, excerpt: 'put the old layout back' },
      { kind: 'user_correction', seq: 6, excerpt: 'typed to this agent' },
    ]);
  });

  it('reads only the disagreements of the stretch, one signal for a message flagged twice, and the flag itself where the stretch holds no message', async () => {
    await said(1, 'before the stretch');
    await flagged(1, 'disagreement');
    await rows([3, 'tool_call'], [4, 'tool_call']);
    await flagged(3, 'disagreement');
    await flagged(4, 'work');
    await said(5, 'no tabs');
    await rows([6, 'tool_call'], [7, 'tool_call']);
    await flagged(6, 'disagreement');
    await flagged(7, 'disagreement');
    await flagged(9, 'disagreement');

    expect(await read(1, 8)).toEqual([
      { kind: 'user_correction', seq: 3, excerpt: 'flag at 3' },
      { kind: 'user_correction', seq: 5, excerpt: 'no tabs' },
    ]);
  });

  it('places a goal on the newest row of any kind written by its close, a sub-agent row included', async () => {
    await rows(
      [1, 'message'],
      [2, 'turn_complete'],
      [3, 'subagent_info'],
      [4, 'shell_open'],
      [5, 'turn_complete'],
    );
    await closedGoal(1, 'not_achieved', 4);

    expect(await read(-1, 5)).toEqual([
      { kind: 'goal_unmet', seq: 4, excerpt: 'not_achieved g1: goal 1' },
    ]);
  });

  it('keeps a goal a later stretch closed before its first row of the kinds the fold reads', async () => {
    await rows(
      [1, 'turn_complete'],
      [2, 'turn_complete'],
      [3, 'subagent_info'],
      [4, 'task_list'],
      [5, 'turn_complete'],
    );
    await closedGoal(1, 'dropped', 3);

    expect(await read(2, 5)).toEqual([
      { kind: 'goal_unmet', seq: 3, excerpt: 'dropped g1: goal 1' },
    ]);
  });

  it('leaves to other stretches a goal closed before its first row or once the row after it was written', async () => {
    await rows(
      [1, 'turn_complete'],
      [2, 'turn_complete'],
      [3, 'turn_complete'],
      [4, 'turn_complete'],
      [5, 'turn_complete'],
      [6, 'turn_complete'],
    );
    await closedGoal(1, 'not_achieved', 1);
    await closedGoal(2, 'not_achieved', 3);
    await closedGoal(3, 'not_achieved', 5);
    await closedGoal(4, 'achieved', 3);

    expect(await read(2, 4)).toEqual([
      { kind: 'goal_unmet', seq: 3, excerpt: 'not_achieved g2: goal 2' },
    ]);
  });

  it('takes into the stretch that opens the thread a goal closed before its first row, and one closed after its newest row', async () => {
    await rows([2, 'message'], [3, 'turn_complete']);
    await closedGoal(1, 'not_achieved', 1);
    await closedGoal(2, 'dropped', 9);

    expect(await read(-1, 3)).toEqual([
      { kind: 'goal_unmet', seq: 2, excerpt: 'not_achieved g1: goal 1' },
      { kind: 'goal_unmet', seq: 3, excerpt: 'dropped g2: goal 2' },
    ]);
  });
});
