import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GoalCheck } from '../../runs/entity/goal-check.entity';
import { Run } from '../../runs/entity/run.entity';
import {
  CHECK_AGENT,
  CHECK_USER,
  goalChecksDb,
  okGoals,
} from '../__tests__/goal-checks-db';
import type { GoalCheckCardInput } from '../chat.types';
import { unprovenGoals } from '../utils/goal-check-rules';
import type { CompleteOutcome } from './goal-check.service';

type Db = Awaited<ReturnType<typeof goalChecksDb>>;

const RUN = 'run-1';
/** Longer than any command here takes, so the call itself answers. */
const INLINE_MS = 60_000;

function checked(outcome: CompleteOutcome) {
  if (outcome.status !== 'checked') {
    throw new Error(`not checked: ${outcome.status}`);
  }
  return outcome.report;
}

describe('GoalCheckService', () => {
  let dir: string;
  let db: Db;
  const marker = () => join(dir, 'ran');
  const runs = () =>
    existsSync(marker()) ? readFileSync(marker(), 'utf8').length : 0;
  /** A command that leaves one byte each time it runs, then goes on as told. */
  const marked = (then = 'true') => `printf x >> '${marker()}'; ${then}`;
  /** Holds the command open until `release()`. */
  const gate = () => join(dir, 'go');
  const HELD = () => `while [ ! -e '${gate()}' ]; do sleep 0.05; done`;

  const agentGoal = async (
    text: string,
    command: string,
    extra: Partial<Parameters<Db['check']>[1]> = {},
  ) =>
    okGoals(
      await db.goals.add(RUN, CHECK_AGENT, [
        { text, source: 'agent', check: db.check(command, extra) },
      ]),
    ).changed[0]!;
  const complete = (id: string, waitMs = INLINE_MS) =>
    db.checks.complete(RUN, CHECK_AGENT, id, 'the suite is green', waitMs);

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'goal-check-'));
    db = await goalChecksDb(dir);
    await db.seedRun(RUN);
  });

  afterEach(async () => {
    db.checks.stopRun(RUN);
    await db.registry.settled(RUN, 5_000);
    // The last write of the run's chain, so nothing writes into a closed database.
    await db.goals.deliverChecks(RUN, new Set());
    await db.orm.close(true);
    rmSync(dir, { recursive: true, force: true });
  });

  it('closes a goal whose command exits 0, with the commit, the time and the end of the output', async () => {
    await agentGoal('All payment tests pass', 'echo "148 passed"');

    const report = checked(await complete('g1'));

    expect(report).toMatchObject({ result: 'passed', exitCode: 0 });
    const goal = await db.goal(RUN, 'g1');
    expect(goal).toMatchObject({
      status: 'achieved',
      closedBy: 'geniro',
      evidence: 'the suite is green',
      check: {
        result: 'passed',
        exitCode: 0,
        proof: 'current',
        proven: true,
        stamp: { sha: db.code.sha, branch: 'main' },
      },
    });
    expect(goal.check?.finishedAt).not.toBeNull();
    expect(await db.goals.checkOutput(RUN, 'g1')).toMatchObject({
      output: expect.stringContaining('148 passed'),
    });
    expect(db.notes.map((note) => note.kind)).toEqual(['check_passed']);
  });

  it('keeps a goal open whose command exits 1, and hands the agent the code and the end of the output', async () => {
    await agentGoal(
      'One charge per order',
      'echo "expected 2 to be 1"; exit 1',
    );

    const report = checked(await complete('g1'));

    expect(report).toMatchObject({
      result: 'failed',
      exitCode: 1,
      output: expect.stringContaining('expected 2 to be 1'),
    });
    expect(await db.goal(RUN, 'g1')).toMatchObject({
      status: 'open',
      check: { result: 'failed', exitCode: 1, proven: false },
    });
    expect(db.notes).toMatchObject([
      { kind: 'check_failed', detail: 'One charge per order · exit 1' },
    ]);
  });

  it('never sends the output with the goals', async () => {
    await agentGoal('Quiet', 'echo "a-line-$((40 + 2))"; exit 1');
    checked(await complete('g1'));

    expect(JSON.stringify(db.announced)).not.toContain('a-line-42');
    const run = await db.runDao.getById(RUN, db.em.fork());
    expect(run?.goals).not.toContain('a-line-42');
    expect(await db.goals.checkOutput(RUN, 'g1')).toMatchObject({
      output: expect.stringContaining('a-line-42'),
    });
  });

  it('counts a command stopped by its time limit as failed, and one the shell cannot find as not started', async () => {
    await agentGoal('Slow', 'sleep 30', { timeoutMinutes: 0.002 });
    await agentGoal('Typo', 'no-such-tool-geniro --all');

    expect(checked(await complete('g1')).result).toBe('timed_out');
    expect(checked(await complete('g2')).result).toBe('could_not_start');

    const rows = await db.goals.checkRows(RUN);
    expect(
      rows.map(({ goal, check }) => [
        check.result,
        check.lastAttempt,
        goal.checkFailedAt !== null,
      ]),
    ).toEqual([
      ['timed_out', null, true],
      ['none', 'could_not_start', false],
    ]);
  });

  it('proves nothing by a pass whose code changed while it ran, names the files and keeps the earlier proof', async () => {
    await agentGoal('Types are clean', marked());
    checked(await complete('g1'));
    const proven = await db.goal(RUN, 'g1');
    okGoals(
      await db.goals.update(RUN, CHECK_USER, 'g1', {
        check: db.check(marked(HELD())),
      }),
    );
    const asked = complete('g1');
    await vi.waitFor(() => expect(runs()).toBe(2));
    db.code.tree = 'tree-2';
    db.code.touched = ['src/retry.ts'];
    await release();

    expect(checked(await asked)).toMatchObject({
      result: 'moved',
      touched: ['src/retry.ts'],
    });
    expect(proven.status).toBe('achieved');
    expect(await db.goal(RUN, 'g1')).toMatchObject({
      status: 'open',
      check: {
        lastAttempt: 'moved',
        result: 'none',
        touched: ['src/retry.ts'],
      },
    });
  });

  it('runs an achieved goal’s check again once the code it ran on is gone', async () => {
    await agentGoal('Types are clean', marked());
    checked(await complete('g1'));
    expect(await complete('g1')).toMatchObject({
      status: 'closed',
      outcome: { status: 'unchanged' },
    });
    expect(runs()).toBe(1);

    db.code.tree = 'tree-2';
    expect(checked(await complete('g1')).result).toBe('passed');

    expect(runs()).toBe(2);
    expect(await db.goal(RUN, 'g1')).toMatchObject({
      status: 'achieved',
      check: { proof: 'current' },
    });
  });

  it('opens an achieved goal again when its check fails on the new code', async () => {
    await agentGoal('Green', `[ ! -e '${join(dir, 'broken')}' ]`);
    checked(await complete('g1'));
    await release('broken');

    okGoals(await db.runForUser(RUN, 'g1'));

    await vi.waitFor(async () =>
      expect(await db.goal(RUN, 'g1')).toMatchObject({
        status: 'open',
        check: { result: 'failed' },
      }),
    );
    expect(db.wakes).toEqual([]);
  });

  describe('a check that outlasts the call', () => {
    it('wakes the agent once, holds the thread until then, and closes the goal as that turn starts', async () => {
      await agentGoal('Slow suite', HELD());

      expect(await complete('g1', 0)).toMatchObject({ status: 'checking' });
      expect(db.waits.toolsOf(RUN)).toEqual(['goals']);
      expect(db.checks.isBusy(RUN)).toBe(true);
      await release();
      await vi.waitFor(() => expect(db.wakes).toHaveLength(1));

      expect(db.wakes[0]!.prompt).toContain('g1: the check passed');
      expect((await db.goal(RUN, 'g1')).status).toBe('open');
      expect(db.waits.toolsOf(RUN)).toEqual(['goals']);
      db.deliver();
      await vi.waitFor(async () =>
        expect((await db.goal(RUN, 'g1')).status).toBe('achieved'),
      );
      expect(db.waits.toolsOf(RUN)).toEqual([]);
      expect(db.wakes).toHaveLength(1);
    });

    it('wakes the agent once about three checks in a row, one run at a time', async () => {
      const live = join(dir, 'live');
      const alone = `[ ! -e '${live}' ] && touch '${live}' && sleep 0.1 && rm '${live}'`;
      await agentGoal('One', `${HELD()}; ${alone}`);
      await agentGoal('Two', `${alone} && exit 1; exit 1`);
      await agentGoal('Three', alone);
      for (const id of ['g1', 'g2', 'g3']) {
        expect((await complete(id, 0)).status).toBe('checking');
      }
      await release();
      await vi.waitFor(() => expect(db.checks.isBusy(RUN)).toBe(true));
      await vi.waitFor(() => expect(db.wakes).toHaveLength(1));

      expect(db.wakes[0]!.prompt).toContain('g1: the check passed');
      expect(db.wakes[0]!.prompt).toContain('g2: the check failed with exit 1');
      expect(db.wakes[0]!.prompt).toContain('g3: the check passed');
    });

    it('hands the result to an agent that asks again first, and takes the wake back', async () => {
      await agentGoal('Slow suite', HELD());
      await complete('g1', 0);
      await release();
      await vi.waitFor(() => expect(db.wakes).toHaveLength(1));

      expect(checked(await complete('g1'))).toMatchObject({ result: 'passed' });

      expect(db.wakes[0]!.withdrawn?.()).toBe(true);
      expect((await db.goal(RUN, 'g1')).status).toBe('achieved');
      expect(db.waits.toolsOf(RUN)).toEqual([]);
    });
  });

  describe('stopping', () => {
    it('ends the running check with the thread’s Stop, forgets the queued one and wakes nobody', async () => {
      await agentGoal('Runs', marked('sleep 30'));
      await agentGoal('Waits', marked());
      await complete('g1', 0);
      await complete('g2', 0);
      await vi.waitFor(() => expect(runs()).toBe(1));
      expect(db.registry.isRunning(RUN)).toBe(true);

      db.checks.stopRun(RUN);
      await db.registry.settled(RUN, INLINE_MS);

      await vi.waitFor(async () => {
        const goals = [await db.goal(RUN, 'g1'), await db.goal(RUN, 'g2')];
        expect(
          goals.map(({ status, check }) => [
            status,
            check?.activity,
            check?.lastAttempt,
          ]),
        ).toEqual([
          ['open', 'none', 'stopped'],
          ['open', 'none', 'stopped'],
        ]);
      });
      expect(db.registry.isRunning(RUN)).toBe(false);
      expect(runs()).toBe(1);
      expect(db.wakes).toEqual([]);
      expect(db.waits.toolsOf(RUN)).toEqual([]);
    });

    it('starts nothing for a request the Stop found still reading the code or asking for the check', async () => {
      await agentGoal('Green', marked());
      const stopping = {
        refresh: vi
          .spyOn(db.proofs, 'refresh')
          .mockImplementationOnce(async () => db.checks.stopRun(RUN)),
        ask: db.goals.askForCheck.bind(db.goals),
      };

      expect(checked(await complete('g1')).result).toBe('stopped');
      expect(stopping.refresh).toHaveBeenCalled();
      vi.spyOn(db.goals, 'askForCheck').mockImplementationOnce(
        async (...args) => {
          const ask = await stopping.ask(...args);
          db.checks.stopRun(RUN);
          return ask;
        },
      );
      expect(checked(await complete('g1')).result).toBe('stopped');

      expect(runs()).toBe(0);
      expect(await db.goal(RUN, 'g1')).toMatchObject({
        status: 'open',
        check: { activity: 'none', lastAttempt: 'stopped' },
      });
      expect(checked(await complete('g1')).result).toBe('passed');
    });

    it('never tells the agent later of a check the Stop took before the call returned', async () => {
      await agentGoal('Stopped', marked());
      await agentGoal('Asked after', 'exit 1');
      const ask = db.goals.askForCheck.bind(db.goals);
      vi.spyOn(db.goals, 'askForCheck').mockImplementationOnce(
        async (...args) => {
          const asked = await ask(...args);
          db.checks.stopRun(RUN);
          return asked;
        },
      );

      await complete('g1', 0);
      await complete('g2', 0);

      await vi.waitFor(() => expect(db.wakes).toHaveLength(1));
      expect(db.wakes[0]!.prompt).toContain('g2: the check failed');
      expect(db.wakes[0]!.prompt).not.toContain('g1');
      expect(runs()).toBe(0);
    });

    it('settles a check whose command had passed by the Stop, and wakes nobody', async () => {
      await agentGoal('Green', marked());
      const read = db.code.read.bind(db.code);
      vi.spyOn(db.code, 'read').mockImplementation(async (...args) => {
        if (runs() === 1) {
          db.checks.stopRun(RUN);
        }
        return read(...args);
      });

      await complete('g1', 0);

      await vi.waitFor(async () =>
        expect((await db.goal(RUN, 'g1')).status).toBe('achieved'),
      );
      await db.registry.settled(RUN, INLINE_MS);
      expect(db.wakes).toEqual([]);
      expect(db.checks.isBusy(RUN)).toBe(false);
    });

    it('starts no queued check of a chat archived meanwhile', async () => {
      await agentGoal('Runs', HELD());
      await agentGoal('Waits', marked());
      await complete('g1', 0);
      const queued = complete('g2');
      await vi.waitFor(async () =>
        expect((await db.goal(RUN, 'g1')).check?.activity).toBe('running'),
      );
      await db.em
        .fork()
        .nativeUpdate(Run, { id: RUN }, { archivedAt: new Date() });
      await release();

      expect(checked(await queued).result).toBe('stopped');
      expect(runs()).toBe(0);
    });

    it('settles a result the agent was not told yet, and takes its wake back', async () => {
      await agentGoal('Slow suite', HELD());
      await complete('g1', 0);
      await release();
      await vi.waitFor(() => expect(db.wakes).toHaveLength(1));

      db.checks.stopRun(RUN);

      expect(db.wakes[0]!.withdrawn?.()).toBe(true);
      await vi.waitFor(async () =>
        expect((await db.goal(RUN, 'g1')).status).toBe('achieved'),
      );
      expect(db.checks.isBusy(RUN)).toBe(false);
    });

    it('keeps the proof a goal had when a second run of its check is stopped', async () => {
      const slow = join(dir, 'slow');
      await agentGoal('Green', marked(`[ ! -e '${slow}' ] || sleep 30`));
      checked(await complete('g1'));
      await release('slow');
      okGoals(await db.runForUser(RUN, 'g1'));
      await vi.waitFor(() => expect(runs()).toBe(2));

      expect(await db.checks.stopCheck(RUN, 'g1')).toBe(true);

      await vi.waitFor(async () =>
        expect(await db.goal(RUN, 'g1')).toMatchObject({
          status: 'achieved',
          check: {
            activity: 'none',
            result: 'passed',
            lastAttempt: 'stopped',
            proven: true,
          },
        }),
      );
    });

    it('drops a run whose command the user replaced, and records nothing of it', async () => {
      await agentGoal('Green', marked(HELD()));
      const asked = complete('g1');
      await vi.waitFor(() => expect(runs()).toBe(1));

      okGoals(
        await db.goals.update(RUN, CHECK_USER, 'g1', {
          check: db.check('exit 1'),
        }),
      );

      expect(checked(await asked).result).toBe('dropped');
      expect(await db.goal(RUN, 'g1')).toMatchObject({
        status: 'open',
        check: { command: 'exit 1', result: 'none', activity: 'none' },
      });
    });
  });

  it('takes no result of a run it let go of for the same command run again', async () => {
    await agentGoal('Green', marked(HELD()));
    await complete('g1', 0);
    await vi.waitFor(() => expect(runs()).toBe(1));
    for (const command of ['exit 1', marked(HELD())]) {
      okGoals(
        await db.goals.update(RUN, CHECK_USER, 'g1', {
          check: db.check(command),
        }),
      );
    }

    okGoals(await db.runForUser(RUN, 'g1'));
    await vi.waitFor(() => expect(runs()).toBe(2));
    await release();

    await vi.waitFor(async () =>
      expect((await db.goal(RUN, 'g1')).check).toMatchObject({
        activity: 'none',
        result: 'passed',
        lastAttempt: null,
      }),
    );
  });

  it('names no code for a command that began before anybody could read it', async () => {
    await agentGoal('Green', marked(HELD()));
    db.code.unread = 'no_window';
    const asked = complete('g1');
    await vi.waitFor(() => expect(runs()).toBe(1));
    db.code.unread = null;
    await release();

    expect(checked(await asked).result).toBe('passed');
    expect((await db.goal(RUN, 'g1')).check).toMatchObject({
      result: 'passed',
      proof: 'unidentified',
      stamp: null,
      stampNote: 'no_window',
    });
  });

  describe('permission', () => {
    it('refuses Run check of a command that is no longer the one on the screen', async () => {
      await agentGoal('Green', marked(), { approved: false });
      const shown = (await db.goal(RUN, 'g1')).check!;
      okGoals(
        await db.goals.update(RUN, CHECK_AGENT, 'g1', {
          check: db.check(marked('exit 1'), { approved: false }),
        }),
      );

      expect(await db.checks.runForUser(RUN, 'g1', shown)).toMatchObject({
        status: 'refused',
        code: 'GOAL_CHECK_CHANGED',
      });

      expect((await db.goal(RUN, 'g1')).check).toMatchObject({
        approved: false,
        activity: 'waiting_approval',
      });
      expect(runs()).toBe(0);
    });

    it.each([
      ['before it is asked for', 'asked'],
      ['while the code is read', 'reading'],
      ['as the check is marked started', 'starting'],
    ] as const)(
      'starts nothing in a folder that stops being a worktree of the chat %s',
      async (_name, moment) => {
        const elsewhere = realpathSync(mkdtempSync(join(tmpdir(), 'goal-wt-')));
        const worktree = join(elsewhere, 'wt');
        const git = (...args: string[]) =>
          execFileSync(
            'git',
            ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args],
            { cwd: dir, stdio: 'ignore' },
          );
        git('init', '-q');
        git('commit', '-q', '--allow-empty', '--no-gpg-sign', '-m', 'first');
        git('worktree', 'add', '-q', '-b', 'side', worktree);
        db.named.push(worktree);
        expect(await db.checks.resolveFolder(RUN, worktree)).toEqual({
          folder: worktree,
        });
        await agentGoal('Green', marked(), { folder: worktree });
        const leave = () => {
          git('worktree', 'remove', '--force', worktree);
          mkdirSync(worktree);
        };
        if (moment === 'asked') {
          leave();
        } else if (moment === 'reading') {
          const read = db.code.read.bind(db.code);
          vi.spyOn(db.code, 'read').mockImplementationOnce(async (...args) => {
            leave();
            return read(...args);
          });
        } else {
          const start = db.goals.startCheck.bind(db.goals);
          vi.spyOn(db.goals, 'startCheck').mockImplementationOnce(
            async (...args) => {
              const started = await start(...args);
              leave();
              return started;
            },
          );
        }

        const report = checked(await complete('g1'));

        expect(report).toMatchObject({
          result: 'could_not_start',
          output: expect.stringContaining('outside this chat'),
        });
        expect(runs()).toBe(0);
        rmSync(elsewhere, { recursive: true, force: true });
      },
    );

    it('starts no process for a command nobody allowed, and starts the same one once it is', async () => {
      await agentGoal('Green', marked(), { approved: false });

      expect((await complete('g1')).status).toBe('waiting_for_user');
      expect(runs()).toBe(0);

      const [card] = await db.goals.cards(RUN);
      await db.checks.answerCard(
        RUN,
        card!.requestId,
        (card!.input as GoalCheckCardInput).commands,
        true,
        db.checks.stopsOf(RUN),
      );
      await vi.waitFor(() => expect(db.wakes).toHaveLength(1));
      expect(runs()).toBe(1);
      expect(db.wakes[0]!.reopens).toBe(true);
    });

    it('takes the user’s mark on an agent’s command for no permission to run it', async () => {
      await agentGoal('Green', marked(), { approved: false });

      okGoals(
        await db.goals.update(RUN, CHECK_USER, 'g1', {
          check: db.check(marked(), { neverStale: true }),
        }),
      );

      expect((await db.goal(RUN, 'g1')).check).toMatchObject({
        neverStale: true,
        approved: false,
        activity: 'waiting_approval',
      });
      expect(await db.goals.cards(RUN)).toHaveLength(1);
    });

    it('refuses a folder outside the chat’s own', async () => {
      expect(await db.checks.resolveFolder(RUN, tmpdir())).toMatchObject({
        reason: expect.stringContaining('outside'),
      });
      expect(await db.checks.resolveFolder(RUN, '..')).toHaveProperty('reason');
      expect(await db.checks.resolveFolder(RUN, undefined)).toEqual({
        folder: db.folder,
      });
    });
  });

  describe('a check the user marked never out of date', () => {
    const markedGoal = async (command: string) =>
      okGoals(
        await db.goals.add(RUN, CHECK_USER, [
          {
            text: 'Old invoices are migrated',
            source: 'user',
            check: db.check(command, { neverStale: true }),
          },
        ]),
      );

    it('holds a success until its first run, and is proven by a command that writes files itself', async () => {
      await markedGoal(marked(HELD()));
      expect(unprovenGoals((await db.goals.list(RUN))!)).toHaveLength(1);
      const asked = complete('g1');
      await vi.waitFor(() => expect(runs()).toBe(1));
      db.code.tree = 'tree-2';
      await release();

      expect(checked(await asked).result).toBe('passed');
      expect(unprovenGoals((await db.goals.list(RUN))!)).toEqual([]);
    });

    it('stays proven after an edit that makes its neighbour out of date', async () => {
      await markedGoal('true');
      await agentGoal('Types are clean', 'true');
      checked(await complete('g1'));
      checked(await complete('g2'));

      db.code.tree = 'tree-2';
      await db.proofs.refresh(RUN);

      const goals = (await db.goals.list(RUN))!;
      expect(
        goals.map(({ status, check }) => [status, check?.proof, check?.proven]),
      ).toEqual([
        ['achieved', 'stale', true],
        ['achieved', 'stale', false],
      ]);
      expect(unprovenGoals(goals).map((goal) => goal.id)).toEqual(['g2']);
      okGoals(
        await db.goals.update(RUN, CHECK_USER, 'g1', {
          check: db.check('true', { neverStale: false }),
        }),
      );
      expect((await db.goal(RUN, 'g1')).check?.proven).toBe(false);
    });

    it('opens when a second run fails', async () => {
      await markedGoal(`[ ! -e '${join(dir, 'broken')}' ]`);
      checked(await complete('g1'));
      await release('broken');
      okGoals(await db.runForUser(RUN, 'g1'));

      await vi.waitFor(async () =>
        expect((await db.goal(RUN, 'g1')).status).toBe('open'),
      );
    });

    it('loses the mark when an agent changes its words, its command or its folder, and never takes one from an agent', async () => {
      const setMark = async (id: string, command: string) =>
        okGoals(
          await db.goals.update(RUN, CHECK_USER, id, {
            check: db.check(command, { neverStale: true }),
          }),
        );
      await agentGoal('Words', 'true', { neverStale: true });
      expect((await db.goal(RUN, 'g1')).check?.neverStale).toBe(false);
      await agentGoal('Command', 'true');
      await setMark('g1', 'true');
      await setMark('g2', 'true');
      expect((await db.goal(RUN, 'g1')).check?.neverStale).toBe(true);

      okGoals(
        await db.goals.update(RUN, CHECK_AGENT, 'g1', { text: 'Other words' }),
      );
      okGoals(
        await db.goals.update(RUN, CHECK_AGENT, 'g2', {
          check: db.check('exit 0'),
        }),
      );

      expect((await db.goal(RUN, 'g1')).check?.neverStale).toBe(false);
      expect((await db.goal(RUN, 'g2')).check?.neverStale).toBe(false);
    });
  });

  describe('after a restart', () => {
    it('marks a check cut off as interrupted, and closes the goal of one that passed and was never told', async () => {
      await agentGoal('Cut off', 'true');
      await agentGoal('Passed', 'true');
      const rows = await db.em.fork().find(GoalCheck, { runId: RUN });
      const em = db.em.fork();
      const asked = {
        pendingEvidence: 'the suite is green',
        askedBy: JSON.stringify(CHECK_AGENT.asker),
      };
      await em.nativeUpdate(
        GoalCheck,
        { goalId: rows[0]!.goalId },
        { activity: 'running', ...asked },
      );
      await em.nativeUpdate(
        GoalCheck,
        { goalId: rows[1]!.goalId },
        { activity: 'none', result: 'passed', proof: 'current', ...asked },
      );

      await db.makeChecks().recover();

      expect(await db.goal(RUN, 'g1')).toMatchObject({
        status: 'open',
        check: { activity: 'none', lastAttempt: 'interrupted' },
      });
      expect(await db.goal(RUN, 'g2')).toMatchObject({ status: 'achieved' });
      expect(db.owed).toHaveLength(2);
      expect(db.wakes).toEqual([]);
    });

    it('removes the checks of runs that are gone, and no other', async () => {
      await agentGoal('Kept', 'true');
      const em = db.em.fork();
      const [kept] = await em.find(GoalCheck, { runId: RUN });
      em.create(GoalCheck, { ...kept!, goalId: 'orphan', runId: 'gone' });
      await em.flush();

      await db.checks.recover();

      expect(
        (await db.em.fork().find(GoalCheck, {})).map((row) => row.runId),
      ).toEqual([RUN]);
    });
  });

  async function release(name = 'go'): Promise<void> {
    await writeFile(join(dir, name), '');
  }
});
