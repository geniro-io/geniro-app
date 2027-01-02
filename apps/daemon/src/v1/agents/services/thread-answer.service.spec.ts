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

import { recordSentStatements } from '../../../db/__tests__/sent-statements';
import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { clearSecrets, registerSecret } from '../../diagnostics/utils/redact';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import type { ItemKind } from '../../runs/runs.types';
import { ItemDao } from '../dao/item.dao';
import { managerReplyKey } from '../utils/manager-reply';
import { STAGE_REMINDER_ROW } from '../utils/thread-answer';
import { ThreadAnswerService } from './thread-answer.service';

const RUN = 'run';
const ANSWER =
  'The cache is cleared: 4 keys were stale, the job now deletes them on write.';
const MONITOR = { monitors: [{ id: 'm1' }] };

describe('ThreadAnswerService (in-memory sqlite)', () => {
  let orm: MikroORM;
  let dao: ItemDao;
  let service: ThreadAnswerService;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Run, Item, NodeState],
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
    await orm.em.fork().insertMany(Run, [
      {
        id: RUN,
        status: 'completed' as const,
        createdAt: new Date(1_000),
        updatedAt: new Date(1_000),
      },
    ]);
    const em = orm.em.fork();
    dao = new ItemDao(em);
    service = new ThreadAnswerService(em, dao);
  });

  function row(
    seq: number,
    kind: ItemKind,
    payload: Record<string, unknown> = {},
    role: string | null = null,
  ): Promise<Item> {
    return dao.create({
      runId: RUN,
      seq,
      kind,
      role,
      payload: JSON.stringify(payload),
    });
  }

  const say = (seq: number, text: string, extra: object = {}) =>
    row(seq, 'message', { text, ...extra }, 'assistant');
  const ask = (seq: number, text: string) =>
    row(seq, 'message', { text }, 'user');
  const tool = (seq: number, name: string, extra: object = {}) =>
    row(seq, 'tool_call', { name, input: {}, ...extra });
  const woke = (seq: number, payload: Record<string, unknown> = MONITOR) =>
    row(seq, 'system', payload);
  const end = (seq: number, payload: Record<string, unknown> = {}) =>
    row(seq, 'turn_complete', payload);
  const mark = (seq: number, message: 'final' | 'previous') =>
    row(seq, 'answer_mark', { message, nodeId: 'lead' });

  const answer = async () => (await service.answersOf([RUN])).get(RUN);

  describe('the messages named as the answer to one from the Manager', () => {
    const fromManager = (seq: number, id: string) =>
      row(
        seq,
        'message',
        { text: `asked ${id}`, clientMessageId: id, fromManager: true },
        'user',
      );
    const answers = (seq: number, message: 'final' | 'previous', id: string) =>
      row(seq, 'answer_mark', {
        message,
        nodeId: 'lead',
        replyTo: managerReplyKey(id),
      });
    const named = async () =>
      (await service.namedRepliesOf(RUN)).map(
        ({ text, asked }) => `${asked.text}: ${text}`,
      );

    it('leaves out an acknowledgement, a progress report and an answer marked for something else', async () => {
      await fromManager(1, 'm-1');
      await mark(2, 'final');
      await say(3, 'Got it, asking the researcher.');
      await end(4);
      await woke(5);
      await mark(6, 'final');
      await say(7, 'The release is out.');
      await end(8);
      expect(await named()).toEqual([]);

      await woke(9);
      await answers(10, 'final', 'm-1');
      await say(11, 'It compares two texts.');
      await end(12);
      expect(await named()).toEqual(['asked m-1: It compares two texts.']);
    });

    it('takes no mark made before the agent had the message for its answer', async () => {
      await ask(1, 'build it');
      await mark(2, 'final');
      await fromManager(3, 'm-1');
      await say(4, 'Built.');
      await end(5);

      expect(await named()).toEqual([]);
    });

    it('tells each message its own answer, also once the user wrote again', async () => {
      await fromManager(1, 'm-1');
      await fromManager(2, 'm-2');
      await say(3, 'The second is a flag.');
      await answers(4, 'previous', 'm-2');
      await ask(5, 'thanks');
      await answers(6, 'final', 'm-1');
      await say(7, 'The first is a cache.');
      await end(8);

      expect(await named()).toEqual([
        'asked m-2: The second is a flag.',
        'asked m-1: The first is a cache.',
      ]);
    });

    it('has it while the thread waits on its own sub-agents, whose turn writes no end, and never the words around a later call', async () => {
      await fromManager(1, 'm-1');
      await say(2, 'Got it.');
      await answers(3, 'final', 'm-1');
      expect(await named()).toEqual([]);
      await say(4, 'It compares two texts.');
      expect(await named()).toEqual(['asked m-1: It compares two texts.']);

      await fromManager(5, 'm-2');
      await answers(6, 'final', 'm-2');
      await say(7, 'Fetching the report.');
      await tool(8, 'mcp__geniro__await_agent');
      expect(await named()).toEqual(['asked m-1: It compares two texts.']);
    });

    it('names neither of two messages said under one final mark', async () => {
      await fromManager(1, 'm-1');
      await answers(2, 'final', 'm-1');
      await say(3, 'Sending it, then I answer.');
      await tool(4, 'Bash');
      await say(5, 'The review of the other task passed.');
      await end(6);

      expect(await named()).toEqual([]);
    });

    it('gives a final answer up rather than show what was said to a message that came over it', async () => {
      await fromManager(1, 'm-1');
      await answers(2, 'final', 'm-1');
      await ask(3, 'wait, which branch?');
      await say(4, 'It is on develop.');
      await end(5);
      expect(await named()).toEqual([]);

      await answers(6, 'final', 'm-1');
      await say(7, 'It compares two texts.');
      await ask(8, 'and who wrote it?');
      await say(9, 'Ada did.');
      await end(10);
      expect(await named()).toEqual(['asked m-1: It compares two texts.']);
    });

    it('names nothing said before the message it is to answer', async () => {
      await say(1, 'Earlier words.');
      await fromManager(2, 'm-1');
      await answers(3, 'previous', 'm-1');
      await end(4);

      expect(await named()).toEqual([]);
    });
  });

  /** The answer, then a turn geniro opened that only closed a stage. */
  async function answerThenStageClose(): Promise<void> {
    await say(1, ANSWER);
    await end(2);
    await woke(3, { message: STAGE_REMINDER_ROW });
    await tool(4, 'mcp__geniro__move_stage');
    await say(5, 'Stage closed.');
    await end(6);
  }

  it('gives the message before the service turns, unmarked', async () => {
    await answerThenStageClose();

    expect(await answer()).toEqual({
      seq: 1,
      text: ANSWER,
      marked: false,
      later: null,
    });
    expect((await service.endingOf(RUN)).text).toBe(ANSWER);
  });

  it('keeps a long table with links whole', async () => {
    const report = [
      '| Check | Result |',
      '| --- | --- |',
      '| [CI](https://example.test/ci) | green |',
      'x'.repeat(15_000),
    ].join('\n');
    await say(1, report);
    await end(2);

    expect((await answer())?.text).toBe(report);
  });

  it('leaves out a thread whose agent has said nothing', async () => {
    await ask(1, 'clear the cache');

    expect((await service.answersOf([RUN])).has(RUN)).toBe(false);
    expect((await service.endingOf(RUN)).text).toBeNull();
  });

  it('never counts what a callee, a delegate or a callee’s tool did', async () => {
    await say(1, ANSWER);
    await row(2, 'thread_outcome');
    await end(3);
    await woke(4);
    await tool(5, 'Bash', { callId: 'call-1' });
    await say(6, `${ANSWER} ${ANSWER}`, { callId: 'call-1' });
    await say(7, `${ANSWER} ${ANSWER}`, { parentToolUseId: 'toolu_1' });
    await say(8, 'Still green.');
    await end(9);

    expect((await answer())?.seq).toBe(1);
  });

  it('takes a short monitor line over a longer one while the work was not declared done', async () => {
    await say(1, 'Waiting for CI: the pull request is open and green so far.');
    await end(2);
    await woke(3);
    await say(4, 'CI failed: 3 tests');
    await end(5);

    expect((await answer())?.text).toBe('CI failed: 3 tests');
    expect((await service.endingOf(RUN)).quiet).toBe(false);
  });

  describe('endingOf, text', () => {
    it('is null for a turn that said nothing, never what an earlier turn answered', async () => {
      await ask(1, 'check the cache');
      await mark(2, 'final');
      await say(3, ANSWER);
      await end(4);
      await ask(5, 'now the logs');
      await tool(6, 'Bash');
      await end(7);

      expect(await service.endingOf(RUN)).toEqual({
        text: null,
        quiet: false,
        answered: false,
      });
    });

    it('is what a later turn brought, not the answer marked before it', async () => {
      await ask(1, 'check the cache');
      await mark(2, 'final');
      await say(3, ANSWER);
      await end(4);
      await woke(5, { wake: [{ member: 'builder' }] });
      await say(6, 'The builder pushed the branch.');
      await end(7);

      expect((await service.endingOf(RUN)).text).toBe(
        'The builder pushed the branch.',
      );
    });

    it('is the answer a later turn named with "previous"', async () => {
      await ask(1, 'check the cache');
      await say(2, ANSWER);
      await end(3);
      await woke(4, { message: STAGE_REMINDER_ROW });
      await mark(5, 'previous');
      await end(6);

      expect((await service.endingOf(RUN)).text).toBe(ANSWER);
    });
  });

  it('masks secrets in the text a notification says and cuts it at 2000 characters', async () => {
    registerSecret('sk-live-4242-secret', 'test-key');
    try {
      await say(1, `key sk-live-4242-secret ${'x'.repeat(5_000)}`);

      const text = (await service.endingOf(RUN)).text!;

      expect(text).not.toContain('sk-live-4242-secret');
      expect(text).toHaveLength(2_000);
    } finally {
      clearSecrets();
    }
  });

  describe('a mark', () => {
    it('with "final" names the last message of the turn it stands in, past any later service line', async () => {
      await ask(1, 'check the cache');
      await say(2, 'Looking.');
      await mark(3, 'final');
      await tool(4, 'Bash');
      await say(5, ANSWER);
      await end(6);
      await woke(7);
      await say(8, 'Still green.');
      await end(9);

      expect(await answer()).toEqual({
        seq: 5,
        text: ANSWER,
        marked: true,
        later: null,
      });
    });

    it.each(['turn_cancelled', 'error'] as const)(
      'with "final" marks nothing in a turn that ended on %s, and an earlier mark stands',
      async (kind) => {
        await say(1, 'Looking.');
        await mark(2, 'final');
        await say(3, 'Half of an ans');
        await row(4, kind);

        expect((await answer())?.marked).toBe(false);
        expect((await service.endingOf(RUN)).answered).toBe(false);

        await mark(5, 'final');
        await say(6, ANSWER);
        await end(7);
        await mark(8, 'final');
        await row(9, kind);

        expect(await answer()).toMatchObject({ seq: 6, marked: true });
      },
    );

    it('with "final" marks nothing when its turn ended with no word after it', async () => {
      await say(1, 'Looking at the numbers.');
      await mark(2, 'final');
      await end(3);

      expect(await answer()).toMatchObject({ seq: 1, marked: false });
    });

    it('with "final" names the answer, not the shorter line on a sub-agent that ended in the same turn', async () => {
      await mark(1, 'final');
      await say(2, ANSWER);
      await row(3, 'subagent_info', { id: 't1', backgroundOpen: false });
      await say(4, 'The check ended too.');
      await end(5);

      expect(await answer()).toEqual({
        seq: 2,
        text: ANSWER,
        marked: true,
        later: null,
      });
    });

    it.each([{ insideTurn: true }, { stopReason: 'team_completed' }])(
      'with "final" is not settled by a turn end of %j',
      async (payload) => {
        await say(1, 'Looking.');
        await mark(2, 'final');
        await end(3, payload);
        await say(4, ANSWER);
        await end(5);

        expect((await answer())?.seq).toBe(4);
        expect((await answer())?.marked).toBe(true);
      },
    );

    it('with "final" marks nothing while its turn still runs', async () => {
      await say(1, 'Checking.');
      await mark(2, 'final');

      expect(await answer()).toEqual({
        seq: 1,
        text: 'Checking.',
        marked: false,
        later: null,
      });
    });

    it('with "previous" names the last message before it, and keeps later real work as a second line', async () => {
      await say(1, ANSWER);
      await mark(2, 'previous');
      await tool(3, 'Bash');
      await say(4, 'Also pushed.');
      await end(5);

      expect(await answer()).toEqual({
        seq: 1,
        text: ANSWER,
        marked: true,
        later: 'Also pushed.',
      });
    });

    it('that the user wrote after marks nothing', async () => {
      await say(1, ANSWER);
      await mark(2, 'previous');
      await ask(3, 'and the logs?');
      await say(4, 'Ok.');
      await end(5);

      expect(await answer()).toEqual({
        seq: 4,
        text: 'Ok.',
        marked: false,
        later: null,
      });
    });

    it('newer than another wins', async () => {
      await say(1, ANSWER);
      await mark(2, 'previous');
      await tool(3, 'Bash');
      await say(4, 'The second answer.');
      await mark(5, 'previous');
      await end(6);

      expect(await answer()).toEqual({
        seq: 4,
        text: 'The second answer.',
        marked: true,
        later: null,
      });
    });

    it('holds further back than the messages read for the fallback', async () => {
      await say(1, ANSWER);
      await mark(2, 'previous');
      let seq = 3;
      for (let step = 1; step <= 30; step += 1) {
        await tool(seq++, 'Bash');
        await say(seq++, `Step ${step} done.`);
      }
      await end(seq);

      expect(await answer()).toMatchObject({
        seq: 1,
        text: ANSWER,
        marked: true,
        later: 'Step 30 done.',
      });
    });
  });

  describe('newsTurnAfter', () => {
    const after = (seq: number) => service.newsTurnAfter(new Map([[RUN, seq]]));

    it('is not the turn that recorded the outcome, nor a quiet one after it, but the next with news', async () => {
      await say(1, ANSWER);
      await tool(2, 'mcp__geniro__record_outcome');
      await row(3, 'thread_outcome');
      await end(4);
      await woke(5);
      await say(6, 'Still green.');
      await end(7);

      expect(await after(3)).toEqual(new Map());

      await woke(8);
      await tool(9, 'Bash');
      await say(10, 'Fixed the red step.');
      const last = await end(11);

      expect(await after(3)).toEqual(
        new Map([
          [RUN, { seq: 11, at: new Date(last.createdAt).toISOString() }],
        ]),
      );
    });

    it('never counts the row a team run closes its pass with as a second turn', async () => {
      await say(1, ANSWER);
      await row(2, 'thread_outcome');
      await end(3);
      await end(4, { stopReason: 'team_completed' });

      expect(await after(2)).toEqual(new Map());
    });
  });

  describe('endingOf, quiet', () => {
    it('is true for a turn that only closed a stage', async () => {
      await answerThenStageClose();

      expect((await service.endingOf(RUN)).quiet).toBe(true);
    });

    async function declaredThenWoken(...turn: (() => Promise<Item>)[]) {
      await say(1, ANSWER);
      await row(2, 'thread_outcome');
      await end(3);
      await woke(4);
      for (const write of turn) {
        await write();
      }
    }

    it('is true for a monitor wake that said a short line, once the outcome was recorded', async () => {
      await declaredThenWoken(
        () => say(5, 'Still green.'),
        () => end(6),
      );

      expect((await service.endingOf(RUN)).quiet).toBe(true);
    });

    it('is false for a turn that did real work', async () => {
      await declaredThenWoken(
        () => tool(5, 'Bash'),
        () => say(6, 'Fixed.'),
        () => end(7),
      );

      expect((await service.endingOf(RUN)).quiet).toBe(false);
    });

    it.each(['thread_outcome', 'answer_mark'] as const)(
      'is false for a turn that itself writes a %s',
      async (kind) => {
        await declaredThenWoken(
          () => row(5, kind, { message: 'previous', nodeId: 'lead' }),
          () => say(6, 'Still green.'),
          () => end(7),
        );

        expect((await service.endingOf(RUN)).quiet).toBe(false);
      },
    );

    it('is false for the first turn, and when the rows cannot be read', async () => {
      await say(1, ANSWER);
      await end(2);

      expect((await service.endingOf(RUN)).quiet).toBe(false);

      await answerThenStageClose();
      vi.spyOn(dao, 'ownFlowRows').mockRejectedValueOnce(new Error('disk'));

      expect((await service.endingOf(RUN)).quiet).toBe(false);
    });
  });

  it('says nothing of an ending when the rows cannot be read', async () => {
    await say(1, ANSWER);
    vi.spyOn(dao, 'ownFlowRows').mockRejectedValueOnce(new Error('disk'));

    expect((await service.endingOf(RUN)).text).toBeNull();
  });

  it('reads no rows for an unchanged thread, and reads it again after any new row', async () => {
    await say(1, ANSWER);
    await end(2);
    await answer();
    const read = vi.spyOn(dao, 'ownFlowRows');
    const { sent, stop } = await recordSentStatements(orm);

    expect((await answer())?.seq).toBe(1);
    stop();

    expect(sent).toHaveLength(1);
    expect(sent[0]!.sql).not.toContain('payload');
    expect(read.mock.calls.flatMap(([windows]) => windows)).toEqual([]);

    await ask(3, 'and the logs?');
    await say(4, 'Attached.');

    expect((await answer())?.text).toBe('Attached.');
    expect(read.mock.calls.flatMap(([windows]) => windows)).not.toEqual([]);
  });

  it('keeps the answer when the outcome and the mark were recorded before it was written', async () => {
    await ask(1, 'check the cache');
    await row(2, 'thread_outcome');
    await mark(3, 'final');
    await say(4, ANSWER);
    await end(5);
    await woke(6);
    await say(7, 'Still green.');
    await end(8);
    expect((await answer())?.later).toBeNull();
    expect((await service.endingOf(RUN)).quiet).toBe(true);
  });

  it("keeps an outcome recorded before its answer current through a monitor's line", async () => {
    await ask(1, 'check the cache');
    await row(2, 'thread_outcome');
    await say(3, ANSWER);
    await end(4);
    await woke(5);
    await say(6, 'Still green.');
    await end(7);
    expect(await service.newsTurnAfter(new Map([[RUN, 2]]))).toEqual(new Map());
  });

  async function thirtyQuietTurns(from: number) {
    let seq = from;
    for (let i = 0; i < 30; i += 1) {
      await woke(seq++);
      await say(seq++, 'Green.');
      await end(seq++);
    }
  }

  it('finds the answer behind more monitor turns than the first read holds', async () => {
    await say(1, ANSWER);
    await row(2, 'thread_outcome');
    await end(3);
    await thirtyQuietTurns(4);
    expect((await answer())?.text).toBe(ANSWER);
  });

  it('counts a command that only names parentToolUseId as work', async () => {
    await say(1, ANSWER);
    await row(2, 'thread_outcome');
    await end(3);
    await woke(4);
    await row(5, 'tool_call', {
      name: 'Bash',
      input: { command: 'rg parentToolUseId' },
    });
    await say(6, 'Found it.');
    await end(7);
    expect((await answer())?.text).toBe('Found it.');
  });

  it.each(['geniro: move_stage', 'geniro-83139c58: move_stage'])(
    'reads a stage move stored as %s as record keeping',
    async (name) => {
      await say(1, ANSWER);
      await end(2);
      await woke(3, { message: STAGE_REMINDER_ROW });
      await tool(4, name);
      await say(5, 'Stage closed.');
      await end(6);
      expect((await answer())?.text).toBe(ANSWER);
    },
  );

  it('shows the newer of two messages that only closed a stage', async () => {
    await woke(1, { message: STAGE_REMINDER_ROW });
    await tool(2, 'mcp__geniro__move_stage');
    await say(3, 'Stage build closed.');
    await end(4);
    await woke(5, { message: STAGE_REMINDER_ROW });
    await tool(6, 'mcp__geniro__move_stage');
    await say(7, 'Stage review closed.');
    await end(8);
    expect((await answer())?.text).toBe('Stage review closed.');
  });

  describe('a turn the CLI opens by itself when background work ended', () => {
    const REMARK =
      'The indexing command ended. Nothing in it changes the answer, which stands above, so there is nothing more to do here.';

    it.each([
      ['a marked answer', 'answer_mark', { message: 'final', nodeId: 'agent' }],
      ['a recorded outcome', 'thread_outcome', {}],
    ] as const)(
      'changes nothing after %s, however long its line is',
      async (_what, kind, payload) => {
        await ask(1, 'Is it done?');
        await row(2, kind, payload);
        await say(3, 'Yes, done.');
        await end(4);
        const before = await answer();

        await row(5, 'shell_info', { id: 't1', workId: 'b1' });
        await say(6, REMARK);
        await end(7);

        expect(before?.text).toBe('Yes, done.');
        expect(await answer()).toEqual(before);
        expect(await service.newsTurnAfter(new Map([[RUN, 2]]))).toEqual(
          new Map(),
        );
        expect(await service.endingOf(RUN)).toEqual({
          text: 'Yes, done.',
          quiet: true,
          answered: true,
        });
      },
    );

    it('is the answer when the agent was only waiting for it', async () => {
      await ask(1, 'run the checks');
      await say(2, 'Waiting for the checks to finish before I answer you.');
      await end(3);
      await row(4, 'shell_info', { id: 't1', workId: 'b1' });
      await say(5, 'All 40 passed.');
      await end(6);

      expect((await answer())?.text).toBe('All 40 passed.');
      expect(await service.endingOf(RUN)).toEqual({
        text: 'All 40 passed.',
        quiet: false,
        answered: false,
      });
    });

    it('keeps what was said of a monitor’s output over "Noted." at its bare end, whose turn is still the ending', async () => {
      await ask(1, 'watch the checks');
      await say(2, 'Waiting for the checks.');
      await end(3);
      const monitor = { id: 'm1', lines: [], omitted: 0 };
      await woke(4, {
        monitors: [{ ...monitor, event: 'batch', lines: ['40 passed'] }],
      });
      await say(5, 'All 40 checks passed.');
      await end(6);
      await woke(7, {
        monitors: [
          { ...monitor, event: 'end', end: { kind: 'exit', code: 0 } },
        ],
      });
      await say(8, 'Noted.');
      await end(9);

      expect(await service.endingOf(RUN)).toEqual({
        text: 'All 40 checks passed.',
        quiet: false,
        answered: false,
      });
    });

    it('is news when it marks a new answer', async () => {
      await ask(1, 'count the rows');
      await mark(2, 'final');
      await say(3, 'The first count found 30 rows, over both tables.');
      await end(4);
      await row(5, 'shell_info', { id: 't1', workId: 'b1' });
      await mark(6, 'final');
      await say(7, 'It is 42.');
      await end(8);

      expect(await service.endingOf(RUN)).toEqual({
        text: 'It is 42.',
        quiet: false,
        answered: true,
      });
    });
  });
});
