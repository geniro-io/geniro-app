import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Item } from '../../runs/entity/item.entity';
import { TriggerThread } from '../../triggers/entity/trigger-thread.entity';
import {
  PROGRESS_EVERY_MS,
  RENEW_MS,
} from '../../triggers/services/trigger-presence.service';
import type { PostedMessage } from '../__tests__/fake-slack';
import {
  age,
  announce,
  answer,
  ask,
  chatFromSlack,
  type Daemon,
  dueStart,
  finish,
  freshWorld,
  heardOut,
  HOUR_MS,
  messagesOf,
  orm,
  OWNER,
  question,
  quiet,
  ready,
  restarted,
  row,
  said,
  shownIn,
  slack,
  states,
  STRANGER,
  turn,
  verdict,
  writeInGeniro,
} from '../__tests__/slack-world';

freshWorld();

const statusesOf = (ts: string): string[] => slack.statuses.get(ts) ?? [];
const reactionsTo = (ts: string): string[] => [
  ...(slack.reactions.get(ts) ?? []),
];

async function status(ts: string, wanted: string): Promise<void> {
  await vi.waitFor(() => {
    expect(statusesOf(ts).at(-1)).toBe(wanted);
  });
}

/** The answer, its record as told and the sign going out each happen apart. */
async function answered(ts: string, words: string): Promise<void> {
  await said(words);
  await status(ts, 'active');
  await vi.waitFor(async () => {
    const em = orm.em.fork();
    const { runId, repliedSeq } = await em.findOneOrFail(TriggerThread, {});
    const last = await em.findOneOrFail(
      Item,
      { runId: runId!, kind: 'message', role: 'assistant' },
      { orderBy: { seq: 'desc' } },
    );
    expect(repliedSeq).toBeGreaterThan(last.seq);
  });
}

/** The agent moves its own list of steps. */
async function steps(
  built: Daemon,
  runId: string,
  list: Record<string, 'pending' | 'in_progress' | 'completed'>,
): Promise<void> {
  await row(runId, 'task_list', {
    mode: 'snapshot',
    tasks: Object.entries(list).map(([title, state], index) => ({
      id: String(index + 1),
      title,
      status: state,
      activeForm: null,
    })),
  });
  built.bus.publish({ runId, item: { kind: 'task_list' } } as never);
}

/** The agent moves single steps of its list; one it only moves is not named again. */
async function moveSteps(
  built: Daemon,
  runId: string,
  tasks: { id: string; title?: string; status: string }[],
): Promise<void> {
  await row(runId, 'task_list', { mode: 'patch', tasks });
  built.bus.publish({ runId, item: { kind: 'task_list' } } as never);
}

/** The owner's second message to a chat at work, once the agent's own row of it stands. */
async function writeOn(
  runId: string,
  threadTs: string,
  text = 'and the logout',
): Promise<{ ts: string; deliveryId: string }> {
  const before = (await messagesOf(runId)).length;
  const { ts } = slack.write(OWNER, text, { threadTs });
  const payload = await vi.waitFor(async () => {
    const rows = await messagesOf(runId);
    expect(rows).toHaveLength(before + 1);
    return JSON.parse(rows.at(-1)!.payload) as { deliveryId: string };
  });
  return { ts, deliveryId: payload.deliveryId };
}

const progressIn = (ts: string): PostedMessage[] =>
  slack.messages.filter(
    ({ threadTs, shown }) =>
      threadTs === ts && /[☐▸☑]|Working…|Waiting for/.test(shown),
  );

describe('while the chat works', () => {
  it('shows that it works from the first message to the answer, and marks that message meanwhile', async () => {
    const built = await ready();
    const { ts } = slack.write(OWNER, 'fix the login');
    await status(ts, 'processing');
    await vi.waitFor(() => {
      expect(reactionsTo(ts)).toEqual(['eyes']);
    });
    const [start] = await vi.waitFor(async () => {
      const due = await built.chats.due();
      expect(due).toHaveLength(1);
      return due;
    });
    const { runId } = await built.chats.start(start!.startId, {
      branch: 'geniro/x',
    });
    await quiet();
    expect(statusesOf(ts)).toEqual(['processing']);
    expect(shownIn(ts)).toEqual([]);

    await answer(built, runId, 'Login done');
    await answered(ts, 'Login done');
    expect(reactionsTo(ts)).toEqual([]);
    expect(shownIn(ts)).toEqual(['Login done']);
    expect(statusesOf(ts)).toEqual(['processing', 'active']);
  });

  it('marks a second message as read once the agent at work has it', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    const second = await writeOn(runId, ts);
    await vi.waitFor(() => {
      expect(reactionsTo(second.ts)).toEqual(['eyes']);
    });
    await row(runId, 'message_read', { deliveryId: second.deliveryId });
    built.bus.publish({ runId, item: { kind: 'message_read' } } as never);
    await vi.waitFor(() => {
      expect(reactionsTo(second.ts)).toEqual(['+1']);
    });
    expect(reactionsTo(ts)).toEqual(['eyes']);

    await answer(built, runId, 'Both done');
    await status(ts, 'active');
    expect(reactionsTo(ts)).toEqual([]);
    expect(reactionsTo(second.ts)).toEqual(['+1']);
  });

  it('shows that it waits for an answer, and works again after it', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    const { requestId } = await question(built, runId);
    const card = await said('Which database?');
    await status(ts, 'suspended');
    slack.press(OWNER, card, 'geniro:pick:0');
    await status(ts, 'processing');
    await verdict(runId, requestId, 'Postgres');
    await answer(built, runId, 'Moved to it');
    await status(ts, 'active');
  });

  it('shows nothing of a turn the user began in Geniro', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await answer(built, runId, 'Login done');
    await answered(ts, 'Login done');
    await writeInGeniro(runId, 'a private matter');
    ask(built, runId);
    announce(built, runId);
    await steps(built, runId, { 'A private step': 'in_progress' });
    await quiet();
    expect(statusesOf(ts)).toEqual(['processing', 'active']);
    expect(shownIn(ts)).toEqual(['Login done']);
  });

  it('puts the sign out after a restart when the work ended meanwhile', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await quiet();
    built.close();
    await turn(runId, 'Login done');
    await finish(built, runId);
    await restarted(built);
    await answered(ts, 'Login done');
    expect(shownIn(ts)).toEqual(['Login done']);
  });

  it('leaves no sign of work on a thread whose chat was deleted', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    built.bus.publishRunDeleted(runId);
    await status(ts, 'active');
    await vi.waitFor(async () => {
      expect(reactionsTo(ts)).toEqual([]);
      expect(await orm.em.fork().count(TriggerThread, {})).toBe(0);
    });
  });

  describe('on a thread whose chat was deleted before Slack answered', () => {
    async function deleted(built: Daemon, runId: string): Promise<void> {
      built.bus.publishRunDeleted(runId);
      await vi.waitFor(async () => {
        expect(await orm.em.fork().count(TriggerThread, {})).toBe(0);
      });
    }

    it('leaves no state of work', async () => {
      const built = await ready();
      const release = slack.hold('agents.sessions.setStatus');
      const { runId, ts } = await chatFromSlack(built);
      await deleted(built, runId);
      release();
      await status(ts, 'active');
    });

    it('leaves no mark on the message', async () => {
      const built = await ready();
      const release = slack.hold('reactions.add');
      const { ts } = slack.write(OWNER, 'fix the login');
      const { startId } = await dueStart(built);
      const { runId } = await built.chats.start(startId, {
        branch: 'geniro/x',
      });
      await vi.waitFor(() => {
        expect(reactionsTo(ts)).toEqual(['eyes']);
      });
      await deleted(built, runId);
      release();
      await vi.waitFor(() => {
        expect(reactionsTo(ts)).toEqual([]);
      });
    });

    it('leaves no list of steps', async () => {
      const built = await ready();
      const { runId, ts } = await chatFromSlack(built);
      await quiet();
      const release = slack.hold('chat.postMessage');
      await steps(built, runId, { 'Read the code': 'in_progress' });
      await said('Read the code');
      await deleted(built, runId);
      release();
      await vi.waitFor(() => {
        expect(progressIn(ts)).toEqual([]);
      });
    });
  });

  it('answers all the same when Slack takes no reaction', async () => {
    const built = await ready();
    slack.refusals.set('reactions.add', 'missing_scope');
    const { runId, ts } = await chatFromSlack(built);
    await answer(built, runId, 'Login done');
    await answered(ts, 'Login done');
    expect(shownIn(ts)).toEqual(['Login done']);
  });
});

describe('the steps of a long task', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Let time go on, and all that waited for it be done. */
  async function pass(ms: number): Promise<void> {
    await vi.advanceTimersByTimeAsync(ms);
    await quiet();
  }

  it('keeps them in one message, edited no oftener than every three seconds, with their names alone', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await row(runId, 'message', { text: 'I will look first' }, 'assistant');
    await steps(built, runId, {
      'Read the code': 'in_progress',
      Fix: 'pending',
    });
    await said('Read the code');
    for (const state of ['pending', 'in_progress', 'completed'] as const) {
      await steps(built, runId, { 'Read the code': 'completed', Fix: state });
      await quiet();
    }
    const [message, ...others] = progressIn(ts);
    expect(others).toEqual([]);
    expect(slack.edits.get(message!.ts)).toBeUndefined();
    await pass(PROGRESS_EVERY_MS);
    await vi.waitFor(() => {
      expect(message!.shown).toBe('☑ Read the code\n☑ Fix');
    });
    expect(slack.edits.get(message!.ts)).toHaveLength(1);
    expect(message!.buttons).toEqual([]);

    await answer(built, runId, 'Fixed');
    await said('Fixed');
    expect(shownIn(ts)).toEqual(['☑ Read the code\n☑ Fix', 'Fixed']);
  });

  it('writes none for a short task, and starts anew with the next one', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await steps(built, runId, { 'Read the code': 'in_progress' });
    await said('Read the code');
    await steps(built, runId, { 'Read the code': 'completed' });
    await answer(built, runId, 'Fixed');
    await status(ts, 'active');

    const second = await writeOn(runId, ts);
    await answer(built, runId, 'Nothing to do there');
    await said('Nothing to do there');
    expect(second.ts).not.toBe(ts);
    expect(progressIn(ts)).toHaveLength(1);

    await writeOn(runId, ts, 'and the search');
    await pass(PROGRESS_EVERY_MS);
    await steps(built, runId, {
      'Read the code': 'completed',
      'Index it': 'in_progress',
    });
    await said('Index it');
    expect(progressIn(ts).map(({ shown }) => shown)).toEqual([
      '☑ Read the code',
      '▸ Index it',
    ]);
  });

  it('shows none of a private turn while a question from Slack waits for its end', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await answer(built, runId, 'Login done');
    await answered(ts, 'Login done');
    await writeInGeniro(runId, 'a private matter');
    await steps(built, runId, { 'Read the salaries': 'in_progress' });
    slack.write(OWNER, 'and the logout', { threadTs: ts });
    await status(ts, 'processing');
    await steps(built, runId, { 'Read the salaries': 'completed' });
    await pass(PROGRESS_EVERY_MS);
    await quiet();
    expect(shownIn(ts)).toEqual(['Login done']);
  });

  it('takes them away once the user writes to the same turn in Geniro, and shows no later one', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await steps(built, runId, { 'Read the code': 'in_progress' });
    await said('Read the code');
    await writeInGeniro(runId, 'and look at the salaries');
    await steps(built, runId, {
      'Read the code': 'completed',
      'Read the salaries': 'in_progress',
    });
    await pass(PROGRESS_EVERY_MS);
    await vi.waitFor(() => {
      expect(shownIn(ts)).toEqual([]);
    });
    await answer(built, runId, 'They are these');
    await status(ts, 'active');
    expect(shownIn(ts).join()).not.toContain('salaries');
  });

  it('goes on with the steps of the turn before when both were asked for in Slack', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await moveSteps(built, runId, [
      { id: '1', title: 'Read the code', status: 'completed' },
      { id: '2', title: 'Write the test', status: 'pending' },
    ]);
    await answer(built, runId, 'Shall I go on?');
    await status(ts, 'active');
    await writeOn(runId, ts, 'yes');
    await pass(PROGRESS_EVERY_MS);
    await moveSteps(built, runId, [{ id: '2', status: 'in_progress' }]);
    await vi.waitFor(() => {
      expect(progressIn(ts).at(-1)?.shown).toBe('▸ Write the test');
    });
  });

  it('names no step an earlier private turn left open, moved or listed again', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await answer(built, runId, 'Login done');
    await answered(ts, 'Login done');
    await writeInGeniro(runId, 'a private matter');
    await moveSteps(built, runId, [
      { id: '1', title: 'Read the salaries', status: 'pending' },
    ]);
    await answer(built, runId, 'They are these');
    await quiet();

    await writeOn(runId, ts);
    await pass(PROGRESS_EVERY_MS);
    await moveSteps(built, runId, [
      { id: '1', status: 'in_progress' },
      { id: '2', title: 'Fix the logout', status: 'pending' },
    ]);
    await vi.waitFor(() => {
      expect(progressIn(ts).at(-1)?.shown).toBe('☐ Fix the logout');
    });
    await pass(PROGRESS_EVERY_MS);
    await steps(built, runId, {
      'Read the salaries': 'completed',
      'Fix the logout': 'in_progress',
    });
    await pass(PROGRESS_EVERY_MS);
    await vi.waitFor(() => {
      expect(progressIn(ts).at(-1)?.shown).toBe('▸ Fix the logout');
    });
    await answer(built, runId, 'Logout done');
    await said('Logout done');
    await quiet();
    expect(
      JSON.stringify([...slack.edits.values(), slack.messages]),
    ).not.toContain('salaries');
  });

  it.each([
    { by: 'a message', sign: true },
    { by: 'a message', sign: false },
    { by: 'an answer', sign: true },
    { by: 'an answer', sign: false },
  ])(
    'takes them away at $by from Geniro, though the agent moves no step after it (Slack shows a sign of work: $sign)',
    async ({ by, sign }) => {
      const built = await ready();
      if (!sign) {
        slack.refusals.set('agents.sessions.setStatus', 'feature_disabled');
      }
      const { ts } = slack.write(OWNER, 'fix the login');
      const [start] = await vi.waitFor(async () => {
        const due = await built.chats.due();
        expect(due).toHaveLength(1);
        return due;
      });
      const { runId } = await built.chats.start(start!.startId, {
        branch: 'geniro/x',
      });
      const asked = by === 'an answer' ? await question(built, runId) : null;
      if (asked !== null) {
        await said('Which database?');
      }
      await quiet();
      await pass(PROGRESS_EVERY_MS);
      await steps(built, runId, { 'Read the code': 'in_progress' });
      await pass(PROGRESS_EVERY_MS);
      await said('Read the code');
      await pass(PROGRESS_EVERY_MS);

      if (asked === null) {
        await writeInGeniro(runId, 'and look at the salaries');
        built.bus.publish({
          runId,
          item: { kind: 'message', role: 'user' },
        } as never);
      } else {
        // The card is announced as gone before the row of its answer stands.
        built.approvals.resolve(runId, asked.requestId, true, 'SQLite');
        announce(built, runId);
        await quiet();
        await verdict(runId, asked.requestId, 'SQLite');
        built.bus.publish({
          runId,
          item: { kind: 'approval_verdict', role: null },
        } as never);
      }
      await pass(PROGRESS_EVERY_MS);
      await vi.waitFor(() => {
        expect(shownIn(ts).join()).not.toContain('Read the code');
      });
      expect(progressIn(ts).map(({ shown }) => shown)).toEqual(
        sign ? [] : [expect.stringContaining('Working…')],
      );
    },
  );

  it('says again that it works before Slack puts the sign out', async () => {
    const built = await ready();
    const { ts } = await chatFromSlack(built);
    await quiet();
    expect(statusesOf(ts)).toEqual(['processing']);
    await pass(RENEW_MS);
    await vi.waitFor(() => {
      expect(statusesOf(ts)).toEqual(['processing', 'processing']);
    });
  });
});

describe('Stop', () => {
  it('stops the chat, says who did, and goes on with the same chat on the next message', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await row(runId, 'message', { text: 'Half of it' }, 'assistant');
    slack.pressStop(OWNER, ts);
    await said(`Stopped by <@${OWNER}>`);
    await status(ts, 'active');
    expect(built.cancel).toHaveBeenCalledExactlyOnceWith(runId);
    await quiet();
    expect(shownIn(ts)).toHaveLength(1);

    await writeOn(runId, ts, 'go on');
    await answer(built, runId, 'All of it');
    await said('All of it');
    expect(shownIn(ts)).toHaveLength(2);
    expect(built.startProjectRun).toHaveBeenCalledOnce();
  });

  it('counts from its owner alone', async () => {
    const built = await ready();
    const { ts } = await chatFromSlack(built);
    slack.pressStop(STRANGER, ts);
    await heardOut();
    await quiet();
    expect(built.cancel).not.toHaveBeenCalled();
    expect(statusesOf(ts)).toEqual(['processing']);
    expect(shownIn(ts)).toEqual([]);
  });

  it('drops a message whose chat has not begun, and one that waits', async () => {
    const built = await ready();
    const { ts } = slack.write(OWNER, 'fix the login');
    await status(ts, 'processing');
    slack.pressStop(OWNER, ts);
    await said('Stopped by');
    await status(ts, 'active');
    expect(await built.chats.due()).toEqual([]);
    expect(await states()).toEqual(['skipped']);
    expect(reactionsTo(ts)).toEqual([]);

    slack.write(OWNER, 'fix it after all', { threadTs: ts });
    const [start] = await vi.waitFor(async () => {
      const due = await built.chats.due();
      expect(due).toHaveLength(1);
      return due;
    });
    await built.chats.start(start!.startId, { branch: 'geniro/x' });
    await quiet();
    expect(built.cancel).not.toHaveBeenCalled();
  });

  it('stops a chat that was being made when it was pressed', async () => {
    const built = await ready();
    const { ts } = slack.write(OWNER, 'fix the login');
    const [start] = await vi.waitFor(async () => {
      const due = await built.chats.due();
      expect(due).toHaveLength(1);
      return due;
    });
    const make = built.startProjectRun.getMockImplementation()!;
    built.startProjectRun.mockImplementationOnce(async (input) => {
      slack.pressStop(OWNER, ts);
      await said('Stopped by');
      return make(input);
    });
    const { runId } = await built.chats.start(start!.startId, {
      branch: 'geniro/x',
    });
    expect(built.cancel).toHaveBeenCalledExactlyOnceWith(runId);
    await status(ts, 'active');
  });

  it('takes a late message with it that waits for Run or Skip', async () => {
    const built = await ready();
    const { ts } = slack.write(OWNER, 'deploy it');
    await vi.waitFor(async () => {
      expect(await states()).toEqual(['queued']);
    });
    await age(HOUR_MS);
    expect(await built.chats.due()).toEqual([]);
    const card = { ...(await said('deploy it')) };
    await quiet();
    slack.pressStop(OWNER, ts);
    await said('Stopped by');
    expect(await states()).toEqual(['skipped']);
    await said('Stopped, so this is not run');
    slack.press(OWNER, card, 'geniro:run');
    await heardOut();
    await quiet();
    expect(await states()).toEqual(['skipped']);
    expect(await built.chats.due()).toEqual([]);
  });

  it('leaves a turn the user began in Geniro alone', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await answer(built, runId, 'Login done');
    await answered(ts, 'Login done');
    await writeInGeniro(runId, 'a private matter');
    slack.write(OWNER, 'and the logout', { threadTs: ts });
    await vi.waitFor(async () => {
      expect(await states()).toContain('queued');
    });
    slack.pressStop(OWNER, ts);
    await said('Stopped by');
    expect(built.cancel).not.toHaveBeenCalled();
    expect(await states()).toEqual(['delivered', 'skipped']);
  });
});

describe('a Slack that shows no such sign', () => {
  it('has one message in its place, with a Stop of Geniro’s own, gone with the answer', async () => {
    const built = await ready();
    slack.refusals.set('agents.sessions.setStatus', 'feature_disabled');
    const { ts } = slack.write(OWNER, 'fix the login');
    const working = await said('Working…');
    expect(working.threadTs).toBe(ts);
    const [start] = await vi.waitFor(async () => {
      const due = await built.chats.due();
      expect(due).toHaveLength(1);
      return due;
    });
    const { runId } = await built.chats.start(start!.startId, {
      branch: 'geniro/x',
    });
    await quiet();
    expect(shownIn(ts)).toEqual([expect.stringContaining('Working…')]);

    await answer(built, runId, 'Login done');
    await vi.waitFor(() => {
      expect(shownIn(ts)).toEqual(['Login done']);
    });
  });

  it('stops on that button, pressed by the owner alone', async () => {
    const built = await ready();
    slack.refusals.set('agents.sessions.setStatus', 'feature_disabled');
    const { ts } = slack.write(OWNER, 'fix the login');
    const working = await said('Working…');
    slack.press(STRANGER, working, 'geniro:stop');
    await heardOut();
    await quiet();
    expect(await states()).toEqual(['queued']);
    slack.press(OWNER, working, 'geniro:stop');
    await said('Stopped by');
    await vi.waitFor(() => {
      expect(progressIn(ts)).toEqual([]);
    });
    expect(await built.chats.due()).toEqual([]);
  });
});
