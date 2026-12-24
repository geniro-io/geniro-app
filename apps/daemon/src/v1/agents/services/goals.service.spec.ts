import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { Run } from '../../runs/entity/run.entity';
import { goalsDb } from '../__tests__/goals-db';
import { GOALS_PER_RUN, type GoalsWriteOutcome } from '../chat.types';
import { RunDao } from '../dao/run.dao';
import { readRunGoals } from '../utils/run-goals';

type Db = Awaited<ReturnType<typeof goalsDb>>;

function ok(outcome: GoalsWriteOutcome) {
  if (outcome.status !== 'ok') {
    throw new Error(`${outcome.status}: ${outcome.reason}`);
  }
  return outcome;
}

describe('GoalsService', () => {
  let db: Db;
  const agent = { kind: 'agent', memberId: 'dev' } as const;

  beforeEach(async () => {
    db = await goalsDb();
    await db.seedRun('run-1', { teamId: 'dev-team' });
  });

  afterEach(async () => {
    await db.orm.close(true);
  });

  it('numbers goals, stamps the team and the member, and keeps them in the run column', async () => {
    const written = ok(
      await db.service.set('run-1', agent, [
        { text: 'export saves a csv', source: 'user' },
        { text: 'spec passes', source: 'agent' },
      ]),
    );

    expect(written.goals.map((goal) => [goal.id, goal.status])).toEqual([
      ['g1', 'open'],
      ['g2', 'open'],
    ]);
    expect(written.goals[0]).toMatchObject({ memberId: 'dev', source: 'user' });
    const run = await new RunDao(db.em).getById('run-1', db.em.fork());
    expect(readRunGoals(run!.goals).map((goal) => goal.id)).toEqual([
      'g1',
      'g2',
    ]);
    expect(db.announced.at(-1)).toMatchObject({
      runId: 'run-1',
      goals: written.goals,
      outcome: null,
    });
    ok(await db.service.close('run-1', agent, 'g1', 'achieved', 'saved'));
    ok(await db.service.close('run-1', agent, 'g2', 'not_achieved', 'red'));
    expect(db.announced.at(-1)?.outcome).toMatchObject({
      kind: 'partial',
      source: 'goals',
    });
  });

  it('replaces only the open goals on set, and never reuses a closed goal’s number', async () => {
    ok(
      await db.service.set('run-1', agent, [
        { text: 'a', source: 'agent' },
        { text: 'b', source: 'agent' },
      ]),
    );
    ok(await db.service.close('run-1', agent, 'g2', 'achieved', 'ran it'));

    const reset = ok(
      await db.service.set('run-1', agent, [{ text: 'c', source: 'agent' }]),
    );

    expect(
      reset.goals.map((goal) => [goal.id, goal.text, goal.status]),
    ).toEqual([
      ['g2', 'b', 'achieved'],
      ['g3', 'c', 'open'],
    ]);
  });

  it('keeps the goals the user added or reworded when an agent sets its own, and names them', async () => {
    const user = { kind: 'user' } as const;
    ok(
      await db.service.add('run-1', user, [
        { text: 'the total matches the export', source: 'user' },
        { text: 'nothing in billing is renamed', source: 'user' },
      ]),
    );
    ok(
      await db.service.add('run-1', agent, [
        { text: 'spec passes', source: 'user' },
        { text: 'readme updated', source: 'agent' },
      ]),
    );
    ok(await db.service.update('run-1', user, 'g3', 'every spec passes'));

    const reset = ok(
      await db.service.set('run-1', agent, [
        { text: 'nothing in billing is renamed', source: 'user' },
        { text: 'the export button works', source: 'user' },
      ]),
    );

    expect(reset.goals.map((goal) => [goal.id, goal.text])).toEqual([
      ['g1', 'the total matches the export'],
      ['g2', 'nothing in billing is renamed'],
      ['g3', 'every spec passes'],
      ['g5', 'the export button works'],
    ]);
    expect(reset.changed.map((goal) => goal.id)).toEqual(['g2', 'g5']);
    expect(reset.kept?.map((goal) => goal.id)).toEqual(['g1', 'g3']);
  });

  it('keeps every open goal from before an update that marks the user’s, those they reworded included', async () => {
    const user = { kind: 'user' } as const;
    ok(
      await db.service.add('run-1', user, [
        { text: 'the total matches the export', source: 'user' },
        { text: 'the old report still opens', source: 'user' },
      ]),
    );
    ok(await db.service.close('run-1', user, 'g2', 'not_achieved', 'red'));
    ok(
      await db.service.add('run-1', agent, [
        { text: 'spec passes', source: 'agent' },
        { text: 'readme updated', source: 'agent' },
      ]),
    );
    ok(await db.service.update('run-1', user, 'g3', 'every spec passes'));
    const connection = db.em.getConnection();
    await connection.execute('alter table run_goals drop column by_user');
    await db.orm.schema.update({ safe: true });

    const first = ok(
      await db.service.set('run-1', agent, [
        { text: 'the export button works', source: 'user' },
      ]),
    );

    expect(
      first.goals.map((goal) => [goal.id, goal.text, goal.evidence]),
    ).toEqual([
      ['g1', 'the total matches the export', null],
      ['g2', 'the old report still opens', 'red'],
      ['g3', 'every spec passes', null],
      ['g4', 'readme updated', null],
      ['g5', 'the export button works', null],
    ]);
    expect(first.kept?.map((goal) => goal.id)).toEqual(['g1', 'g3', 'g4']);

    const second = ok(
      await db.service.set('run-1', agent, [
        { text: 'the export button is labelled', source: 'user' },
      ]),
    );
    expect(second.goals.map((goal) => goal.id)).toEqual([
      'g1',
      'g2',
      'g3',
      'g4',
      'g6',
    ]);
  });

  it('counts the user’s kept goals toward the cap of a set, and changes nothing when it is passed', async () => {
    const texts = (count: number, source: 'user' | 'agent') =>
      Array.from({ length: count }, (_, i) => ({
        text: `${source} goal ${i}`,
        source,
      }));
    ok(await db.service.add('run-1', { kind: 'user' }, texts(2, 'user')));
    ok(await db.service.add('run-1', agent, texts(1, 'agent')));

    expect(
      await db.service.set('run-1', agent, texts(GOALS_PER_RUN - 1, 'agent')),
    ).toMatchObject({ status: 'refused', code: 'TOO_MANY_GOALS' });
    expect(await db.service.list('run-1')).toHaveLength(3);
  });

  it('closes with evidence, refuses a second close, and reopens', async () => {
    ok(await db.service.add('run-1', agent, [{ text: 'a', source: 'agent' }]));

    const closed = ok(
      await db.service.close('run-1', agent, 'g1', 'not_achieved', 'flaky'),
    );
    expect(closed.changed[0]).toMatchObject({
      status: 'not_achieved',
      evidence: 'flaky',
    });
    expect(closed.changed[0]!.closedAt).not.toBeNull();

    const recorded = (await db.service.list('run-1'))!;
    expect(
      await db.service.close('run-1', agent, 'g1', 'achieved', 'again'),
    ).toEqual({
      status: 'unchanged',
      goals: recorded,
      reason:
        'g1 is already closed (not_achieved) — nothing changed; reopen it first to close it as achieved',
    });
    expect(
      await db.service.close('run-1', agent, 'g1', 'not_achieved', 'again'),
    ).toMatchObject({
      status: 'unchanged',
      reason: 'g1 is already closed (not_achieved) — nothing changed',
    });
    expect(await db.service.list('run-1')).toEqual(recorded);
    expect(await db.service.remove('run-1', agent, 'g1')).toMatchObject({
      status: 'refused',
      code: 'GOAL_CLOSED',
    });

    const reopened = ok(
      await db.service.reopen('run-1', { kind: 'user' }, 'g1'),
    );
    expect(reopened.changed[0]).toMatchObject({
      status: 'open',
      evidence: null,
      closedAt: null,
      memberId: null,
    });
  });

  it('never hands a removed goal’s number out again', async () => {
    ok(
      await db.service.add('run-1', agent, [
        { text: 'a', source: 'agent' },
        { text: 'b', source: 'agent' },
      ]),
    );
    ok(await db.service.remove('run-1', agent, 'g2'));

    const added = ok(
      await db.service.add('run-1', agent, [{ text: 'c', source: 'agent' }]),
    );

    expect(added.goals.map((goal) => goal.id)).toEqual(['g1', 'g3']);
  });

  it('lets the user, never an agent, reword a closed goal', async () => {
    ok(await db.service.add('run-1', agent, [{ text: 'a', source: 'agent' }]));
    ok(await db.service.close('run-1', agent, 'g1', 'achieved', 'done'));

    expect(await db.service.update('run-1', agent, 'g1', 'b')).toMatchObject({
      status: 'refused',
      code: 'GOAL_CLOSED',
    });
    expect(
      ok(await db.service.update('run-1', { kind: 'user' }, 'g1', 'b'))
        .goals[0],
    ).toMatchObject({ text: 'b', status: 'achieved' });
  });

  it('announces the outcome recorded meanwhile, not one derived from the goals', async () => {
    ok(await db.service.add('run-1', agent, [{ text: 'a', source: 'agent' }]));
    await new RunDao(db.em).updateWithoutActivity(
      'run-1',
      {
        threadOutcome: JSON.stringify({
          kind: 'abandoned',
          summary: 'called off',
          source: 'recorded',
          seq: 9,
        }),
      },
      db.em.fork(),
    );

    ok(await db.service.close('run-1', agent, 'g1', 'achieved', 'done'));

    expect(db.announced.at(-1)?.outcome).toMatchObject({
      kind: 'abandoned',
      source: 'recorded',
    });
  });

  it('marks a stored success as diverging once any goal of the run ends not achieved', async () => {
    ok(
      await db.service.add(
        'run-1',
        agent,
        Array.from({ length: 12 }, (_, i) => ({
          text: `goal ${i + 1}`,
          source: 'agent' as const,
        })),
      ),
    );
    await new RunDao(db.em).updateWithoutActivity(
      'run-1',
      {
        threadOutcome: JSON.stringify({
          kind: 'success',
          summary: 'shipped',
          source: 'recorded',
          seq: 9,
        }),
      },
      db.em.fork(),
    );
    for (let n = 2; n <= 12; n += 1) {
      ok(await db.service.close('run-1', agent, `g${n}`, 'achieved', 'done'));
    }
    expect(db.announced.at(-1)?.outcome).toMatchObject({
      kind: 'success',
      divergesFromGoals: true,
    });

    ok(await db.service.close('run-1', agent, 'g1', 'dropped', 'not needed'));

    expect(db.announced.at(-1)?.outcome).toMatchObject({
      kind: 'success',
      divergesFromGoals: false,
    });
    ok(await db.service.reopen('run-1', { kind: 'user' }, 'g1'));
    ok(await db.service.close('run-1', agent, 'g1', 'not_achieved', 'red'));
    expect(db.announced.at(-1)?.outcome).toMatchObject({
      kind: 'success',
      divergesFromGoals: true,
    });
  });

  it('refuses an unknown goal, a run that is gone, and a list past the cap', async () => {
    expect(await db.service.update('run-1', agent, 'g9', 'x')).toMatchObject({
      status: 'refused',
      code: 'GOAL_NOT_FOUND',
    });
    expect(
      await db.service.add('gone', agent, [{ text: 'x', source: 'agent' }]),
    ).toMatchObject({ status: 'refused', code: 'RUN_NOT_FOUND' });
    const many = Array.from({ length: GOALS_PER_RUN + 1 }, (_, i) => ({
      text: `goal ${i}`,
      source: 'agent' as const,
    }));
    expect(await db.service.add('run-1', agent, many)).toMatchObject({
      status: 'refused',
      code: 'TOO_MANY_GOALS',
    });
  });

  it('files a chat agent’s goals under no member', async () => {
    await db.seedRun('chat-1');
    const written = ok(
      await db.service.add('chat-1', { kind: 'agent', memberId: 'agent' }, [
        { text: 'a', source: 'agent' },
      ]),
    );
    expect(written.goals[0]!.memberId).toBeNull();
  });

  it('keeps the goals after the run row is gone', async () => {
    ok(await db.service.add('run-1', agent, [{ text: 'a', source: 'agent' }]));
    const fork = db.em.fork();
    await fork.nativeDelete(Run, { id: 'run-1' });

    const rows = await db.em
      .fork()
      .getKysely<{ run_goals: { run_id: string } }>()
      .selectFrom('run_goals')
      .select('run_id')
      .execute();
    expect(rows).toEqual([{ run_id: 'run-1' }]);
  });
});
