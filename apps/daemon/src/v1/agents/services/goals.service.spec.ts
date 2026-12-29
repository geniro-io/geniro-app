import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Run } from '../../runs/entity/run.entity';
import {
  CHECK_AGENT,
  CHECK_USER,
  goalChecksDb,
} from '../__tests__/goal-checks-db';
import { goalsDb } from '../__tests__/goals-db';
import {
  GOALS_PER_RUN,
  type GoalShown,
  type GoalsWriteOutcome,
} from '../chat.types';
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

describe('an agent changing a goal', () => {
  let dir: string;
  let db: Awaited<ReturnType<typeof goalChecksDb>>;
  const RUN = 'run-1';

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'goal-change-'));
    db = await goalChecksDb(dir);
    await db.seedRun(RUN);
  });

  afterEach(async () => {
    db.checks.stopRun(RUN);
    await db.registry.settled(RUN, 5_000);
    await db.goals.deliverChecks(RUN, new Set());
    await db.orm.close(true);
    rmSync(dir, { recursive: true, force: true });
  });

  /** The goals of the protection table, each the run's only one, as `g1`. */
  const GOALS = {
    typed: async () => {
      ok(
        await db.goals.add(RUN, CHECK_USER, [{ text: 'goal', source: 'user' }]),
      );
    },
    'requested with a check': async () => {
      ok(
        await db.goals.add(RUN, CHECK_AGENT, [
          { text: 'goal', source: 'user', check: db.check('true') },
        ]),
      );
    },
    'requested with no check': async () => {
      ok(
        await db.goals.add(RUN, CHECK_AGENT, [
          { text: 'goal', source: 'user' },
        ]),
      );
    },
    'its own': async () => {
      ok(
        await db.goals.add(RUN, CHECK_AGENT, [
          { text: 'goal', source: 'agent', check: db.check('true') },
        ]),
      );
    },
    'its own after a failure': async () => {
      ok(
        await db.goals.add(RUN, CHECK_AGENT, [
          { text: 'goal', source: 'agent', check: db.check('exit 1') },
        ]),
      );
      await db.checks.complete(RUN, CHECK_AGENT, 'g1', 'done', 60_000);
      expect((await db.goal(RUN, 'g1')).check?.result).toBe('failed');
    },
  };
  type GoalKind = keyof typeof GOALS;
  const PROTECTED: readonly GoalKind[] = [
    'typed',
    'requested with a check',
    'its own after a failure',
  ];
  const CHANGES = {
    'new words': () =>
      db.goals.update(RUN, CHECK_AGENT, 'g1', { text: 'less' }),
    'another command': () =>
      db.goals.update(RUN, CHECK_AGENT, 'g1', { check: db.check('exit 0') }),
    'a removal': () => db.goals.remove(RUN, CHECK_AGENT, 'g1', 'too hard'),
    'a drop': () =>
      db.goals.close(RUN, CHECK_AGENT, 'g1', 'dropped', 'too hard'),
  };
  type ChangeKind = keyof typeof CHANGES;
  const table = (Object.keys(GOALS) as GoalKind[]).flatMap((goal) =>
    (Object.keys(CHANGES) as ChangeKind[]).map(
      (change) => [change, goal, PROTECTED.includes(goal)] as const,
    ),
  );

  it.each(table)(
    '%s of a goal %s waits on the user’s card: %s',
    async (change, kind, asks) => {
      await GOALS[kind]();
      const before = (await db.goals.list(RUN))!;

      const outcome = ok(await CHANGES[change]());

      const after = (await db.goals.list(RUN))!;
      if (asks) {
        expect(outcome.asked?.map((goal) => goal.id)).toEqual(['g1']);
        expect(after).toMatchObject(before);
        expect(after[0]?.pendingChange).toBeDefined();
        expect(await db.goals.cards(RUN)).toHaveLength(1);
      } else {
        expect(outcome.asked ?? []).toEqual([]);
        expect(after).not.toEqual(before);
        expect(await db.goals.cards(RUN)).toEqual([]);
      }
    },
  );

  it.each([
    ['requested with a check', true],
    ['its own', false],
    ['its own after a failure', true],
  ] as const)(
    'taking the check off a goal %s, or giving it another limit, waits on the card: %s',
    async (kind, asks) => {
      await GOALS[kind]();
      const { command } = (await db.goal(RUN, 'g1')).check!;

      const longer = ok(
        await db.goals.update(RUN, CHECK_AGENT, 'g1', {
          check: db.check(command, { timeoutMinutes: 5 }),
        }),
      );
      expect((longer.asked ?? []).length).toBe(asks ? 1 : 0);
      if (asks) {
        const [card] = await db.goals.cards(RUN);
        await db.goals.answerChangeCard(RUN, card!.requestId, false);
      }
      const off = ok(
        await db.goals.update(RUN, CHECK_AGENT, 'g1', { check: null }),
      );
      expect((off.asked ?? []).length).toBe(asks ? 1 : 0);
      expect((await db.goal(RUN, 'g1')).check === undefined).toBe(!asks);
    },
  );

  it.each([
    ['typed', 'kept'],
    ['requested with a check', 'kept'],
    ['requested with no check', 'replaced'],
    ['its own', 'replaced'],
    ['its own after a failure', 'kept'],
  ] as const)('a set without a goal %s leaves it %s', async (kind, fate) => {
    await GOALS[kind]();

    const set = ok(
      await db.goals.set(RUN, CHECK_AGENT, [{ text: 'new', source: 'agent' }]),
    );

    expect(set.goals.map((goal) => goal.text)).toEqual(
      fate === 'kept' ? ['goal', 'new'] : ['new'],
    );
    expect(set.kept?.map((goal) => goal.id)).toEqual(
      fate === 'kept' ? ['g1'] : [],
    );
  });

  it('a set repeated once its check passed keeps the one goal, its permission and its result, out of date too', async () => {
    const draft = {
      text: 'goal',
      source: 'agent',
      check: db.check('true'),
    } as const;
    ok(await db.goals.set(RUN, CHECK_AGENT, [draft]));
    await db.checks.complete(RUN, CHECK_AGENT, 'g1', 'done', 60_000);
    const proven = await db.goal(RUN, 'g1');
    expect(proven.status).toBe('achieved');

    expect(ok(await db.goals.set(RUN, CHECK_AGENT, [draft])).goals).toEqual([
      proven,
    ]);
    db.code.tree = 'tree-2';
    await db.proofs.refresh(RUN);
    expect(
      ok(await db.goals.set(RUN, CHECK_AGENT, [draft])).goals,
    ).toMatchObject([
      { id: 'g1', status: 'achieved', check: { proof: 'stale' } },
    ]);

    const other = { ...draft, check: db.check('exit 0') };
    expect(
      ok(await db.goals.set(RUN, CHECK_AGENT, [other])).goals.map(
        ({ id, status }) => [id, status],
      ),
    ).toEqual([
      ['g1', 'achieved'],
      ['g2', 'open'],
    ]);
  });

  it('a set naming a protected goal with another command asks, and one with the same command keeps its result', async () => {
    await GOALS['its own after a failure']();
    const again = ok(
      await db.goals.set(RUN, CHECK_AGENT, [
        { text: 'goal', source: 'agent', check: db.check('exit 1') },
      ]),
    );
    expect(again.asked ?? []).toEqual([]);
    expect(again.goals).toMatchObject([
      { id: 'g1', check: { result: 'failed' } },
    ]);

    const other = ok(
      await db.goals.set(RUN, CHECK_AGENT, [
        { text: 'goal', source: 'agent', check: db.check('true') },
      ]),
    );
    expect(other.asked?.map((goal) => goal.id)).toEqual(['g1']);
    expect(other.goals).toMatchObject([
      { id: 'g1', check: { command: 'exit 1', result: 'failed' } },
    ]);
  });

  it('reopening a goal clears no failure: rewording it still asks', async () => {
    await GOALS['its own after a failure']();
    ok(await db.goals.close(RUN, CHECK_AGENT, 'g1', 'not_achieved', 'red'));
    ok(await db.goals.reopen(RUN, CHECK_AGENT, 'g1'));
    expect((await db.goal(RUN, 'g1')).check?.result).toBe('none');

    const reworded = ok(
      await db.goals.update(RUN, CHECK_AGENT, 'g1', { text: 'less' }),
    );

    expect(reworded.asked).toHaveLength(1);
  });

  it('changes nothing on “Keep as is”, and exactly what was shown on “Accept the change”', async () => {
    await GOALS['its own after a failure']();
    const before = await db.goal(RUN, 'g1');
    const ask = () =>
      db.goals.update(RUN, CHECK_AGENT, 'g1', {
        text: 'less',
        check: db.check('exit 0', { approved: false }),
        reason: 'out of scope',
      });
    ok(await ask());
    let [card] = await db.goals.cards(RUN);
    expect(card?.input).toMatchObject({
      goalId: 'g1',
      why: 'failed',
      failedExitCode: 1,
      before: { text: 'goal', check: { command: 'exit 1' } },
      after: { text: 'less', check: { command: 'exit 0' } },
      reason: 'out of scope',
    });

    await db.goals.answerChangeCard(RUN, card!.requestId, false);
    expect(await db.goal(RUN, 'g1')).toEqual(before);

    ok(await ask());
    [card] = await db.goals.cards(RUN);
    await db.goals.answerChangeCard(RUN, card!.requestId, true);
    expect(await db.goal(RUN, 'g1')).toMatchObject({
      text: 'less',
      status: 'open',
      check: { command: 'exit 0', approved: true, result: 'none' },
    });
    expect(ok(await ask()).asked ?? []).toEqual([]);
    expect(
      ok(await db.goals.remove(RUN, CHECK_AGENT, 'g1')).asked,
    ).toHaveLength(1);
  });

  it('proves nothing of a goal reworded on the user’s word by a check that was running before', async () => {
    const go = join(dir, 'go');
    ok(
      await db.goals.add(RUN, CHECK_USER, [
        {
          text: 'goal',
          source: 'user',
          check: db.check(`while [ ! -e '${go}' ]; do sleep 0.05; done`),
        },
      ]),
    );
    ok(await db.goals.update(RUN, CHECK_AGENT, 'g1', { text: 'less' }));
    const [card] = await db.goals.cards(RUN);
    ok(await db.runForUser(RUN, 'g1'));
    await vi.waitFor(async () =>
      expect((await db.goal(RUN, 'g1')).check?.activity).toBe('running'),
    );

    await db.goals.answerChangeCard(RUN, card!.requestId, true);
    writeFileSync(go, '');
    await vi.waitFor(() => expect(db.checks.isBusy(RUN)).toBe(false));

    expect(await db.goal(RUN, 'g1')).toMatchObject({
      text: 'less',
      status: 'open',
      check: { activity: 'none', result: 'none', proven: false },
    });
  });

  it('retires a card about a goal that moved on, and applies nothing of a late press', async () => {
    await GOALS.typed();
    ok(await db.goals.update(RUN, CHECK_AGENT, 'g1', { text: 'less' }));
    const [card] = await db.goals.cards(RUN);

    ok(await db.goals.update(RUN, CHECK_USER, 'g1', { text: 'more' }));

    expect(await db.goals.cards(RUN)).toEqual([]);
    expect(
      await db.goals.answerChangeCard(RUN, card!.requestId, true),
    ).toBeNull();
    expect((await db.goal(RUN, 'g1')).text).toBe('more');
  });

  it('refuses a second request while a card stands, and any change while the check runs', async () => {
    await GOALS.typed();
    ok(await db.goals.update(RUN, CHECK_AGENT, 'g1', { text: 'less' }));
    expect(
      await db.goals.update(RUN, CHECK_AGENT, 'g1', { text: 'least' }),
    ).toMatchObject({ status: 'refused', code: 'GOAL_CHANGE_PENDING' });

    ok(
      await db.goals.add(RUN, CHECK_AGENT, [
        { text: 'slow', source: 'agent', check: db.check('sleep 30') },
      ]),
    );
    await db.checks.complete(RUN, CHECK_AGENT, 'g2', 'done', 0);
    expect(
      await db.goals.update(RUN, CHECK_AGENT, 'g2', { check: null }),
    ).toMatchObject({ status: 'refused', code: 'GOAL_CHECKING' });
    expect(
      await db.goals.close(RUN, CHECK_AGENT, 'g2', 'dropped', 'x'),
    ).toMatchObject({ status: 'refused', code: 'GOAL_CHECKING' });
  });

  it('leaves one line in the thread for an unasked change of a requested goal, and none for its own with no check', async () => {
    await GOALS['requested with no check']();
    ok(await db.goals.update(RUN, CHECK_AGENT, 'g1', { text: 'less' }));
    ok(
      await db.goals.add(RUN, CHECK_AGENT, [{ text: 'own', source: 'agent' }]),
    );
    ok(await db.goals.update(RUN, CHECK_AGENT, 'g2', { text: 'owned' }));

    expect(db.notes.map(({ kind, goalIds }) => [kind, goalIds])).toEqual([
      ['goal_changed', ['g1']],
    ]);
  });
});

describe('a check the user decides', () => {
  const RUN = 'run-1';
  let dir: string;
  let db: Awaited<ReturnType<typeof goalChecksDb>>;

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'goal-confirm-'));
    db = await goalChecksDb(dir);
    await db.seedRun(RUN);
  });

  afterEach(async () => {
    await db.orm.close(true);
    rmSync(dir, { recursive: true, force: true });
  });

  const picture = (id: string): GoalShown => ({
    id,
    text: 'The new screen',
    at: new Date(0).toISOString(),
    picture: { attachmentId: 'a.png', mediaType: 'image/png', name: 'a.png' },
    page: null,
  });

  it('a picture from the agent proves nothing, the user’s press on exactly it does', async () => {
    ok(
      await db.goals.add(RUN, CHECK_AGENT, [
        {
          text: 'The screen is right',
          source: 'agent',
          check: db.check('', { kind: 'picture' }),
        },
      ]),
    );
    ok(await db.goals.show(RUN, 'g1', 'picture', picture('first'), null));
    expect(await db.goal(RUN, 'g1')).toMatchObject({
      status: 'open',
      check: { proven: false },
    });
    ok(await db.goals.show(RUN, 'g1', 'picture', picture('second'), null));

    expect(
      await db.goals.close(RUN, CHECK_USER, 'g1', 'achieved', 'ok', {
        text: 'The screen is right',
        kind: 'picture',
        shown: 'first',
      }),
    ).toMatchObject({ status: 'refused', code: 'GOAL_SHOWN_CHANGED' });
    ok(
      await db.goals.close(RUN, CHECK_USER, 'g1', 'achieved', 'ok', {
        text: 'The screen is right',
        kind: 'picture',
        shown: 'second',
      }),
    );

    expect(await db.goal(RUN, 'g1')).toMatchObject({
      status: 'achieved',
      closedBy: 'user',
      check: { proven: true },
    });
  });

  it('puts another check on a card that names what the user would give up', async () => {
    ok(
      await db.goals.add(RUN, CHECK_AGENT, [
        {
          text: 'The screen is right',
          source: 'agent',
          check: db.check('', { kind: 'picture' }),
        },
      ]),
    );
    const asked = ok(
      await db.goals.update(RUN, CHECK_AGENT, 'g1', {
        check: db.check('true', { approved: false }),
      }),
    );
    expect(asked.asked?.map(({ id }) => id)).toEqual(['g1']);
    const [card] = await db.goals.cards(RUN);
    expect(card?.input).toMatchObject({
      why: 'confirms',
      before: { check: { kind: 'picture' } },
      after: { check: { command: 'true' } },
    });

    await db.goals.answerChangeCard(RUN, card!.requestId, true);

    const { check } = await db.goal(RUN, 'g1');
    expect(check).toMatchObject({ command: 'true', approved: true });
    expect(check?.kind).toBeUndefined();
  });
});
