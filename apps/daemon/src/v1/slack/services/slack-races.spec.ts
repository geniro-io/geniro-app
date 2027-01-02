import { randomUUID } from 'node:crypto';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ProjectDao } from '../../projects/dao/project.dao';
import type { Project } from '../../projects/entity/project.entity';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import { TriggerMessage } from '../../triggers/entity/trigger-message.entity';
import { TriggerThread } from '../../triggers/entity/trigger-thread.entity';
import { DIRECT_PLACE, TriggerPostError } from '../../triggers/triggers.types';
import {
  age,
  announce,
  answer,
  answerInGeniro,
  ask,
  chatFromSlack,
  connected,
  type Daemon,
  daemon,
  diesAfter,
  dueStart,
  finish,
  freshWorld,
  heardOut,
  held,
  HOUR_MS,
  library,
  messagesOf,
  never,
  orm,
  OTHER_TOKENS,
  OWNER,
  project,
  question,
  quiet,
  ready,
  restarted,
  row,
  said,
  seedRun,
  shownIn,
  slack,
  START,
  states,
  STRANGER,
  TOKENS,
  turn,
  verdict,
  writeInGeniro,
} from '../__tests__/slack-world';
import { SlackPort } from './slack.port';
import { type SlackApiClient, SlackApiError } from './slack-api.client';

freshWorld();

const rowsOf = (runId: string): Promise<number> =>
  orm.em.fork().count(Item, { runId });

/** A second place for the same direct messages, pointed at another project. */
async function otherProject(): Promise<Project> {
  return new ProjectDao(orm.em).create({
    name: 'Other',
    folder: project.folder.replace(/\/[^/]+$/, ''),
    agentId: 'builder',
  });
}

const RULE = {
  source: 'slack',
  place: DIRECT_PLACE,
  placeName: 'Direct messages',
  teamSlug: 'crew',
} as const;

describe('S1: who is heard changes while a message is on its way in', () => {
  it('keeps no message of the owner before once somebody else is the owner', async () => {
    const built = await ready();
    const admitted = held(built.threads, 'at');
    slack.write(OWNER, 'deploy it');
    await admitted.reached();
    const { code } = await built.connection.issueCode();
    slack.write(STRANGER, code!.value, { channel: 'D2' });
    await quiet();
    admitted.release();
    await vi.waitFor(async () => {
      expect((await built.connection.status()).owner?.userId).toBe(STRANGER);
    });
    await heardOut();
    expect(await states()).toEqual([]);
    expect(await built.chats.due()).toEqual([]);
  });

  it('keeps nothing that was on its way in when Slack was disconnected', async () => {
    const built = await ready();
    const admitted = held(built.threads, 'keep');
    slack.write(OWNER, 'deploy it');
    await admitted.reached();
    const cut = built.connection.disconnect();
    await quiet();
    admitted.release();
    await cut;
    await quiet();
    expect(await states()).toEqual([]);
    expect(await orm.em.fork().count(TriggerThread, {})).toBe(0);
  });

  it('hands nothing to the agent after Disconnect was done', async () => {
    const built = await ready();
    const { ts } = await chatFromSlack(built);
    const passing = held(built.replies, 'isElsewhere', true);
    slack.write(OWNER, 'and the logout', { threadTs: ts });
    await passing.reached();
    let sentBefore: number | null = null;
    const cut = built.connection.disconnect().then(() => {
      sentBefore = built.sendMessage.mock.calls.length;
    });
    await quiet();
    passing.release();
    await cut;
    await quiet();
    expect(built.sendMessage).toHaveBeenCalledTimes(sentBefore!);
  });

  it('hands on nothing that waits in a database copied from another Geniro', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await writeInGeniro(runId, 'a private matter');
    slack.write(OWNER, 'and the logout', { threadTs: ts });
    await vi.waitFor(async () => {
      expect(await states()).toContain('queued');
    });
    built.close();
    const copy = daemon(randomUUID());
    await quiet();
    await answer(copy, runId, 'a private answer');
    await quiet();
    expect(copy.sendMessage).not.toHaveBeenCalled();
    expect(await states()).toContain('queued');
  });

  it('writes no answer to Slack after Disconnect was done', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    const reading = held(built.replies, 'endingView');
    void answer(built, runId, 'the plan nobody else may see');
    await reading.reached();
    await built.connection.disconnect();
    reading.release();
    await quiet();
    await quiet();
    expect(JSON.stringify(slack.messages)).not.toContain('nobody else');
  });

  it('starts one chat and binds nothing when the conversation is forgotten while it starts', async () => {
    const built = await ready();
    slack.write(OWNER, 'fix the login');
    const { startId } = await dueStart(built);
    const make = built.startProjectRun.getMockImplementation()!;
    let go!: () => void;
    const open = new Promise<void>((resolve) => {
      go = resolve;
    });
    built.startProjectRun.mockImplementation(async (input) => {
      await open;
      return make(input);
    });
    const started = built.chats.start(startId, START);
    await vi.waitFor(async () => {
      expect(await states()).toEqual(['starting']);
    });
    await built.connection.disconnect();
    expect(await built.chats.finishedStarts([startId])).toEqual([]);
    go();
    const { runId } = await started;
    await quiet();
    expect(await orm.em.fork().count(Run, { id: runId })).toBe(1);
    expect(await orm.em.fork().count(TriggerThread, {})).toBe(0);
  });
});

describe('S1: what waits its turn when Slack is cut off', () => {
  it.each(['a press', 'an answer in words', 'an order'])(
    'takes %s no more, though its sender still reads as the owner',
    async (what) => {
      const built = await ready();
      const { runId, ts } = await chatFromSlack(built);
      const { respond } =
        what === 'an order'
          ? { respond: vi.fn() }
          : await question(built, runId);
      const card = what === 'an order' ? null : await said('Which database?');
      const heard = held(
        ...((what === 'a press'
          ? [built.replies, 'questionsOf']
          : what === 'an order'
            ? [built.replies, 'isElsewhere']
            : [built.replies, 'wasAnsweredWith']) as [object, string]),
        true,
      );
      if (what === 'a press') {
        slack.press(OWNER, card!, 'geniro:pick:0');
      } else {
        slack.write(OWNER, 'Postgres', { threadTs: ts });
      }
      await heard.reached();
      const cutting = held(built.secrets, 'delete');
      const cut = built.connection.disconnect();
      await cutting.reached();
      heard.release();
      await quiet();
      expect(respond).not.toHaveBeenCalled();
      expect(built.sendMessage).not.toHaveBeenCalled();
      cutting.release();
      await cut;
    },
  );
});

describe('S1: words on their way out', () => {
  it('tells the owner before nothing of what starts once somebody else is the owner', async () => {
    const built = await ready();
    const { ts } = slack.write(OWNER, 'fix the login');
    const { startId } = await dueStart(built);
    const linking = held(built.runs, 'getById');
    const started = built.chats.start(startId, START);
    await linking.reached();
    const { code } = await built.connection.issueCode();
    slack.write(STRANGER, code!.value, { channel: 'D2' });
    await vi.waitFor(async () => {
      expect((await built.connection.status()).owner?.userId).toBe(STRANGER);
    });
    linking.release();
    const { runId } = await started;
    await answer(built, runId, 'Login done');
    await quiet();
    expect(shownIn(ts)).toEqual([]);
  });

  it('tries nothing again over the connection of another app', async () => {
    const built = daemon();
    const busy = {
      source: 'slack',
      workspaceId: 'T1',
      fits: () => true,
      post: vi.fn(async () => {
        throw new TriggerPostError('busy', true, 10);
      }),
      update: vi.fn(),
      remove: vi.fn(),
      setState: vi.fn(),
      mark: vi.fn(),
      remarks: vi.fn(),
    } as const;
    const next = {
      ...busy,
      post: vi.fn(async () => ({ messageId: '1', at: new Date() })),
    };
    built.ports.open(busy);
    const sender = { userId: OWNER, workspaceId: 'T1' };
    await built.senders.appoint('slack', sender);
    const told = built.replies.say(
      { source: 'slack', placeId: 'D1', rootId: '1', sender },
      { kind: 'note', text: 'This channel does not start work yet.' },
    );
    await vi.waitFor(() => {
      expect(busy.post).toHaveBeenCalled();
    });
    built.ports.open(next);
    expect(await told).toBeNull();
    expect(next.post).not.toHaveBeenCalled();
  });
});

describe('what shows that the chat works, when Slack is cut off', () => {
  const step = async (built: Daemon, runId: string): Promise<void> => {
    await row(runId, 'task_list', {
      mode: 'snapshot',
      tasks: [{ id: '1', title: 'Read the salaries', status: 'in_progress' }],
    });
    built.bus.publish({ runId, item: { kind: 'task_list' } } as never);
  };

  it('writes no steps to Slack after Disconnect was done', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    await quiet();
    const reading = held(built.replies, 'isAskedHere', true);
    await step(built, runId);
    await reading.reached();
    await built.connection.disconnect();
    const asked = new Map(slack.asked);
    reading.release();
    await quiet();
    await quiet();
    expect(slack.asked).toEqual(asked);
    expect(JSON.stringify(slack.messages)).not.toContain('salaries');
  });

  it('writes no steps to the thread of the owner before once somebody else is the owner', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await quiet();
    const reading = held(built.replies, 'isAskedHere', true);
    await step(built, runId);
    await reading.reached();
    const { code } = await built.connection.issueCode();
    slack.write(STRANGER, code!.value, { channel: 'D2' });
    await vi.waitFor(async () => {
      expect((await built.connection.status()).owner?.userId).toBe(STRANGER);
    });
    reading.release();
    await quiet();
    await quiet();
    expect(shownIn(ts).join()).not.toContain('salaries');
  });

  it('sends nothing more with the token of a connection that was cut, whoever still holds it', async () => {
    const built = await ready();
    const port = built.ports.of('slack')!;
    await built.connection.disconnect();
    const asked = new Map(slack.asked);
    const thread = { placeId: 'D1', rootId: '1' };
    for (const call of [
      port.post(thread, { kind: 'note', text: 'late' }),
      port.setState(thread, 'working'),
      port.mark(thread, '1', 'seen', true),
      port.remarks(thread, { after: null, before: '2' }),
    ]) {
      await expect(call).rejects.toMatchObject({ passing: true });
    }
    expect(slack.asked).toEqual(asked);
  });
});

describe('what Slack asked to write later, once somebody else is the owner', () => {
  const LATER_MS = 5_000;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Slack takes none of the next call, and says when to come again. */
  const busyOnce = (built: Daemon, method: 'post' | 'update') =>
    vi
      .spyOn(built.ports.of('slack')!, method)
      .mockRejectedValueOnce(new TriggerPostError('busy', true, LATER_MS));

  const handOver = async (built: Daemon): Promise<void> => {
    const { code } = await built.connection.issueCode();
    slack.write(STRANGER, code!.value, { channel: 'D2' });
    await vi.waitFor(async () => {
      expect((await built.connection.status()).owner?.userId).toBe(STRANGER);
    });
    await quiet();
  };

  const later = async (): Promise<void> => {
    await vi.advanceTimersByTimeAsync(LATER_MS);
    await quiet();
    await heardOut();
    await quiet();
  };

  const everShown = (): string =>
    JSON.stringify([slack.messages, ...slack.edits.values()]);

  it('does not say why a start failed', async () => {
    const built = await ready();
    slack.write(OWNER, 'fix the login');
    const { startId } = await dueStart(built);
    const post = busyOnce(built, 'post');
    await built.chats.startFailed(startId, 'no room in /Users/me/salaries');
    await vi.waitFor(() => {
      expect(post).toHaveBeenCalled();
    });
    await handOver(built);
    await later();
    expect(everShown()).not.toContain('salaries');
  });

  it('says why a start failed to the same owner', async () => {
    const built = await ready();
    slack.write(OWNER, 'fix the login');
    const { startId } = await dueStart(built);
    const post = busyOnce(built, 'post');
    await built.chats.startFailed(startId, 'no room');
    await vi.waitFor(() => {
      expect(post).toHaveBeenCalled();
    });
    await quiet();
    await later();
    await said('no room');
  });

  it('does not say what became of a card', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    await question(built, runId);
    const card = await said('Which database?');
    const update = busyOnce(built, 'update');
    slack.press(OWNER, card, 'geniro:pick:0');
    await vi.waitFor(() => {
      expect(update).toHaveBeenCalled();
    });
    await handOver(built);
    await later();
    expect(everShown()).not.toContain('Answered');
  });

  it('does not answer a message that opened no conversation', async () => {
    const built = await ready();
    const post = busyOnce(built, 'post');
    slack.write(OWNER, '  ');
    await vi.waitFor(() => {
      expect(post).toHaveBeenCalled();
    });
    await handOver(built);
    await later();
    expect(everShown()).not.toContain('Write what the agent should do');
  });

  it('still takes the buttons off the cards left open', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    await question(built, runId);
    const card = await said('Which database?');
    const update = busyOnce(built, 'update');
    await handOver(built);
    expect(update).toHaveBeenCalled();
    await later();
    await vi.waitFor(() => {
      expect(card.shown).toContain('Answer this one in Geniro.');
    });
    expect(card.buttons).toEqual([]);
  });
});

describe('Stop that waits its turn', () => {
  const stops = [
    ['Slack’s own Stop', false],
    ['the button in its place', true],
  ] as const;

  async function working(button: boolean) {
    const built = await ready();
    if (button) {
      slack.refusals.set('agents.sessions.setStatus', 'feature_disabled');
    }
    const { ts } = slack.write(OWNER, 'fix the login');
    const { startId } = await dueStart(built);
    const { runId } = await built.chats.start(startId, START);
    const sign = button ? await said('Working…') : null;
    return {
      built,
      runId,
      ts,
      stop: () =>
        sign === null
          ? slack.pressStop(OWNER, ts)
          : slack.press(OWNER, sign, 'geniro:stop'),
    };
  }

  it.each(stops)(
    'does nothing by %s once Disconnect began',
    async (_, button) => {
      const { built, stop } = await working(button);
      const passing = held(built.triggers, 'ofThread', true);
      const cutting = held(built.secrets, 'delete');
      stop();
      await passing.reached();
      const cut = built.connection.disconnect();
      await cutting.reached();
      passing.release();
      await quiet();
      await quiet();
      expect(built.cancel).not.toHaveBeenCalled();
      cutting.release();
      await cut;
    },
  );

  it.each(stops)(
    'does nothing by %s at a place that was switched off, and says so',
    async (_, button) => {
      const { built, runId, stop } = await working(button);
      const [place] = await built.triggers.list();
      await built.triggers.update(place!.id, { enabled: false });
      stop();
      await said('was switched off');
      await quiet();
      expect(built.cancel).not.toHaveBeenCalled();
      expect((await built.runs.getById(runId))?.status).toBe('running');
    },
  );
});

describe('a new owner who could not be saved', () => {
  it('leaves the one before with their threads, and the code still good', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    const { respond } = ask(built, runId);
    announce(built, runId);
    const card = { ...(await said('pnpm test')) };
    const { code } = await built.connection.issueCode();
    const db = orm.em.getConnection();
    await db.execute(
      "create trigger full_disk before insert on trigger_owners begin select raise(abort, 'disk is full'); end",
    );
    slack.write(STRANGER, code!.value, { channel: 'D2' });
    await quiet();
    await quiet();
    const status = await built.connection.status();
    expect(status.owner?.userId).toBe(OWNER);
    expect(status.code?.value).toBe(code!.value);
    expect(await orm.em.fork().count(TriggerThread, {})).toBe(1);
    expect(shownIn(ts).join()).not.toContain('Answer this one in Geniro');
    slack.press(OWNER, card, 'geniro:allow');
    await vi.waitFor(() => {
      expect(respond).toHaveBeenCalledOnce();
    });

    await db.execute('drop trigger full_disk');
    slack.write(STRANGER, code!.value, { channel: 'D2' });
    await vi.waitFor(async () => {
      expect((await built.connection.status()).owner?.userId).toBe(STRANGER);
    });
    expect(await orm.em.fork().count(TriggerThread, {})).toBe(0);
  });
});

describe('S2: words given in Geniro', () => {
  it.each(['while the agent works', 'after its turn ended'])(
    'keeps out of Slack what follows a question answered in Geniro %s',
    async (when) => {
      const built = await ready();
      const { runId, ts } = await chatFromSlack(built);
      const { requestId } = await question(built, runId);
      await said('Which database?');
      if (when === 'after its turn ended') {
        await turn(runId, 'I asked you something');
      }
      await answerInGeniro(built, runId, requestId, 'the salary table');
      if (when === 'after its turn ended') {
        await row(
          runId,
          'message',
          { text: 'the salary table', cardIds: [requestId] },
          'user',
        );
      }
      await answer(built, runId, 'the salaries are these');
      const em = orm.em.fork();
      const [words] = await em.find(
        Item,
        { runId, role: 'assistant' },
        { orderBy: { seq: 'desc' }, limit: 1 },
      );
      await vi.waitFor(async () => {
        const [thread] = await orm.em.fork().find(TriggerThread, {});
        expect(thread!.repliedSeq).toBeGreaterThan(words!.seq);
      });
      expect(shownIn(ts).join()).not.toContain('salaries are');
    },
  );

  it.each(['while the agent works', 'after its turn ended'])(
    'brings back what follows a question answered in Slack %s',
    async (when) => {
      const built = await ready();
      const { runId } = await chatFromSlack(built);
      const { requestId, respond } = await question(built, runId);
      const card = await said('Which database?');
      if (when === 'after its turn ended') {
        await turn(runId, 'I asked you something');
      }
      slack.press(OWNER, card, 'geniro:pick:1');
      await vi.waitFor(() => {
        expect(respond).toHaveBeenCalledOnce();
      });
      await heardOut();
      await verdict(runId, requestId, 'SQLite');
      if (when === 'after its turn ended') {
        await row(
          runId,
          'message',
          { text: 'SQLite', cardIds: [requestId] },
          'user',
        );
      }
      await answer(built, runId, 'SQLite it is');
      await said('SQLite it is');
    },
  );

  it('keeps out of Slack what follows a secret given in Geniro, whose row holds no words', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    const { requestId } = await question(built, runId, [
      { question: 'The database password?', options: [], secret: true },
    ]);
    await said('Geniro');
    built.approvals.resolve(runId, requestId, true, 'hunter2hunter2');
    await row(runId, 'approval_verdict', { id: requestId, allow: true });
    announce(built, runId);
    await answer(built, runId, 'the salaries are these');
    await said('is not shown here');
    expect(shownIn(ts).join()).not.toContain('salaries are');
  });

  it('brings back what follows a permission given in Geniro, which holds no words', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    const { requestId } = ask(built, runId);
    announce(built, runId);
    await said('pnpm test');
    built.approvals.resolve(runId, requestId, true);
    await row(runId, 'approval_verdict', { id: requestId, allow: true });
    await answer(built, runId, 'the tests pass');
    await said('the tests pass');
  });

  it('goes by what this place kept, not by how a message is numbered', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await row(
      runId,
      'message',
      { text: 'mine', clientMessageId: 'msg-from-somewhere-else' },
      'user',
    );
    await answer(built, runId, 'a private answer');
    await said('is not shown here');
    expect(shownIn(ts).join()).not.toContain('private');
  });

  it('asks a team for a turn of its own when it saw none running', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await answer(built, runId, 'First done');
    await said('First done');
    slack.write(OWNER, 'and the logout', { threadTs: ts });
    await vi.waitFor(() => {
      expect(built.sendMessage).toHaveBeenCalledOnce();
    });
    expect(built.sendMessage.mock.calls[0]![2]).toMatchObject({
      ownTurn: true,
    });
  });
});

describe('S4: one conversation starts one chat', () => {
  it('hands out no second start while the first is still being made', async () => {
    const built = await ready();
    const { ts } = slack.write(OWNER, 'fix the login');
    const { startId } = await dueStart(built);
    slack.write(OWNER, 'and the logout', { threadTs: ts });
    await heardOut();
    const second = (await orm.em.fork().find(TriggerMessage, {})).find(
      ({ id }) => id !== startId,
    )!.id;
    await built.threads.handOut(second, {
      projectId: project.id,
      folder: project.folder,
    });
    const make = built.startProjectRun.getMockImplementation()!;
    let go!: () => void;
    const open = new Promise<void>((resolve) => {
      go = resolve;
    });
    built.startProjectRun.mockImplementationOnce(async (input) => {
      await open;
      return make(input);
    });
    const first = built.chats.start(startId, START);
    await vi.waitFor(async () => {
      expect(await states()).toContain('starting');
    });
    expect(await built.chats.due()).toEqual([]);
    await expect(built.chats.start(second, START)).rejects.toMatchObject({
      errorCode: expect.stringMatching(/^TRIGGER_/) as string,
    });
    go();
    const { runId } = await first;
    await vi.waitFor(async () => {
      expect(await messagesOf(runId)).toHaveLength(2);
    });
    expect(built.startProjectRun).toHaveBeenCalledOnce();
  });

  it('hands on what was written at the very moment its chat was made', async () => {
    const built = await ready();
    const { ts } = slack.write(OWNER, 'fix the login');
    const { startId } = await dueStart(built);
    const linking = held(built.runs, 'getById');
    const started = built.chats.start(startId, START);
    await linking.reached();
    const keeping = held(built.threads, 'keep');
    slack.write(OWNER, 'and the logout', { threadTs: ts });
    await keeping.reached();
    linking.release();
    const { runId } = await started;
    keeping.release();
    await vi.waitFor(() => {
      expect(built.sendMessage).toHaveBeenCalledWith(
        runId,
        'and the logout',
        expect.anything(),
      );
    });
  });

  it('gives a chat its first words when Geniro stopped before it began to work', async () => {
    const built = await ready();
    slack.write(OWNER, 'fix the login');
    const { startId } = await dueStart(built);
    let made: string | null = null;
    built.startProjectRun.mockImplementation(async (input) => {
      made = (await seedRun({ id: input.runId, status: 'failed' })).id;
      await row(made, 'error', { message: 'stopped', interrupted: true });
      return never;
    });
    void built.chats.start(startId, START);
    await vi.waitFor(async () => {
      expect(made === null ? 0 : await rowsOf(made)).toBe(1);
    });
    const again = await restarted(built);
    await vi.waitFor(() => {
      expect(again.sendMessage).toHaveBeenCalledWith(
        made,
        'fix the login',
        expect.anything(),
      );
    });
    expect(slack.messages.map(({ shown }) => shown).join()).not.toContain(
      'not known',
    );
  });

  it('says that it does not know how far a chat got that has its first words and nothing after them', async () => {
    const built = await ready();
    const { ts } = slack.write(OWNER, 'fix the login');
    const { startId } = await dueStart(built);
    let made: string | null = null;
    built.startProjectRun.mockImplementation(async (input) => {
      made = (await seedRun({ id: input.runId, status: 'failed' })).id;
      await row(made, 'message', { text: input.storedPrompt }, 'user');
      await row(made, 'error', { message: 'stopped', interrupted: true });
      return never;
    });
    void built.chats.start(startId, START);
    await vi.waitFor(async () => {
      expect(made === null ? 0 : await rowsOf(made)).toBe(2);
    });
    const again = await restarted(built);
    expect((await said('is not known')).threadTs).toBe(ts);
    expect(again.sendMessage).not.toHaveBeenCalled();
    slack.write(OWNER, 'fix the login', { threadTs: ts });
    await vi.waitFor(() => {
      expect(again.sendMessage).toHaveBeenCalledOnce();
    });
  });

  it('says in the thread that a team stopped with Geniro, and goes on from the reply there', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    built.close();
    await row(runId, 'error', {
      message: 'team run interrupted',
      interrupted: true,
      continues: true,
    });
    await orm.em.fork().nativeUpdate(
      Run,
      { id: runId },
      {
        restartContinuation: JSON.stringify({
          cause: 'crash',
          held: true,
          turns: [{ memberId: 'lead' }],
          calls: [],
          failedCalls: [],
          monitors: [],
          commands: [],
        }),
      },
    );
    const again = await restarted(built);
    expect((await said('Geniro stopped while')).threadTs).toBe(ts);
    slack.write(OWNER, 'go on', { threadTs: ts });
    await vi.waitFor(() => {
      expect(again.sendMessage).toHaveBeenCalledOnce();
    });
  });
});

describe('S5: a message that waited too long, again', () => {
  it('asks once more when the second question did not get through', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await answer(built, runId, 'First done');
    await said('First done');
    await writeInGeniro(runId, 'a private matter');
    slack.write(OWNER, 'deploy it', { threadTs: ts, ts: slack.ts(HOUR_MS) });
    slack.press(OWNER, await said('Run it now'), 'geniro:run');
    await vi.waitFor(async () => {
      expect(await states()).toContain('queued');
    });
    await orm.em
      .fork()
      .nativeUpdate(
        TriggerMessage,
        { state: 'queued' },
        { approvedAt: new Date(Date.now() - HOUR_MS) },
      );
    slack.refusals.set('chat.postMessage', 'not_in_channel');
    await answer(built, runId, 'a private answer');
    await vi.waitFor(async () => {
      expect(await states()).toContain('stale');
    });
    await quiet();
    slack.refusals.clear();
    slack.dropConnections();
    await vi.waitFor(() => {
      expect(
        slack.messages.filter(({ buttons }) =>
          buttons.some(({ actionId }) => actionId === 'geniro:run'),
        ),
      ).toHaveLength(1);
    });
    expect(built.sendMessage).not.toHaveBeenCalled();
  });

  it('asks about a late message of a chat that was made and never began', async () => {
    const built = await ready();
    slack.write(OWNER, 'deploy it');
    const { startId } = await dueStart(built);
    let made = false;
    built.startProjectRun.mockImplementation(async (input) => {
      await seedRun({ id: input.runId, status: 'failed' });
      made = true;
      return never;
    });
    void built.chats.start(startId, START);
    await vi.waitFor(() => {
      expect(made).toBe(true);
    });
    await age(HOUR_MS);
    const again = await restarted(built);
    await said('Run it now');
    expect(again.sendMessage).not.toHaveBeenCalled();
  });
});

describe('S7: a message that arrives after the question it was written before', () => {
  it.each(['a moment', 'an hour'])(
    'is no answer to it when it is %s late',
    async (late) => {
      const built = await ready();
      const { runId, ts } = await chatFromSlack(built);
      const written = slack.ts(late === 'an hour' ? HOUR_MS : 0);
      const { respond } = await question(built, runId);
      const card = await said('Which database?');
      slack.write(OWNER, 'and the logout', { threadTs: ts, ts: written });
      if (late === 'an hour') {
        slack.press(OWNER, await said('Run it now'), 'geniro:run');
      }
      await heardOut();
      await quiet();
      expect(respond).not.toHaveBeenCalled();
      slack.press(OWNER, card, 'geniro:pick:0');
      await vi.waitFor(() => {
        expect(built.sendMessage).toHaveBeenCalledWith(
          runId,
          'and the logout',
          expect.anything(),
        );
      });
      expect(respond).toHaveBeenCalledExactlyOnceWith(true, 'Postgres');
    },
  );
});

describe('S8: Geniro stops between an answer and its record', () => {
  it.each(['closeCard', 'settleAnswer'] as const)(
    'leaves a question that still waits answerable from Slack (%s)',
    async (method) => {
      const built = await ready();
      const { runId, ts } = await chatFromSlack(built);
      const asked = await question(built, runId);
      const card = await said('Which database?');
      const died = diesAfter(built.threads, method);
      if (method === 'closeCard') {
        slack.press(OWNER, card, 'geniro:pick:1');
      } else {
        slack.write(OWNER, 'SQLite', { threadTs: ts });
      }
      await died.reached();
      built.close();

      // The answer never got as far as the chat's own row, so the question is put back.
      const again = daemon();
      const respond = vi.fn((_allow: boolean, _answer?: string) => true);
      again.approvals.track({
        runId,
        memberId: 'agent',
        requestId: asked.requestId,
        toolName: 'AskUserQuestion',
        input: {},
        question: true,
        origin: 'question',
        respond,
      });
      again.connection.onApplicationBootstrap();
      await connected(again);
      const shown = await vi.waitFor(() => {
        const newest = slack.messages
          .filter(({ buttons }) => buttons.length > 0)
          .at(-1);
        expect(newest).toBeDefined();
        return newest!;
      });
      slack.press(OWNER, shown, 'geniro:pick:0');
      await vi.waitFor(() => {
        expect(respond).toHaveBeenCalledExactlyOnceWith(true, 'Postgres');
      });
    },
  );

  it('gives the agent an answer once, though Geniro stopped before it noted that', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    const { requestId, respond } = await question(built, runId);
    await said('Which database?');
    const move = built.threads.move.bind(built.threads);
    vi.spyOn(built.threads, 'move').mockImplementation(
      async (id, from, to, fields) =>
        to === 'delivered' ? never : move(id, from, to, fields),
    );
    vi.spyOn(built.threads, 'settleAnswer').mockReturnValue(never);
    slack.write(OWNER, 'SQLite', { threadTs: ts });
    await vi.waitFor(() => {
      expect(respond).toHaveBeenCalledOnce();
    });
    await verdict(runId, requestId, 'SQLite');
    await finish(built, runId);
    const again = await restarted(built);
    await vi.waitFor(async () => {
      expect(await states()).toEqual(['delivered', 'delivered']);
    });
    expect(again.sendMessage).not.toHaveBeenCalled();
  });

  it('holds back what followed an answer nobody noted the origin of, and says so', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await answer(built, runId, 'First done');
    await said('First done');
    await orm.em.fork().nativeUpdate(Run, { id: runId }, { status: 'running' });
    const { requestId, respond } = await question(built, runId);
    const card = await said('Which database?');
    vi.spyOn(built.threads, 'closeCard').mockReturnValue(never);
    slack.press(OWNER, card, 'geniro:pick:1');
    await vi.waitFor(() => {
      expect(respond).toHaveBeenCalledOnce();
    });
    await verdict(runId, requestId, 'SQLite');
    await turn(runId, 'SQLite it is');
    await orm.em
      .fork()
      .nativeUpdate(Run, { id: runId }, { status: 'completed' });
    await restarted(built);
    await said('is not shown here');
    expect(shownIn(ts).join()).not.toContain('SQLite it is');
  });

  it('takes the same words said in both places for neither the origin of the answer', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    const { requestId } = await question(built, runId);
    await said('Which database?');
    const reading = held(built.replies, 'wasAnsweredWith');
    slack.write(OWNER, 'SQLite', { threadTs: ts });
    await reading.reached();
    await answerInGeniro(built, runId, requestId, 'SQLite');
    reading.release();
    await vi.waitFor(async () => {
      expect(await states()).toEqual(['delivered', 'delivered']);
    });
    expect(built.sendMessage).not.toHaveBeenCalled();
    await answer(built, runId, 'a private answer');
    await said('is not shown here');
    expect(shownIn(ts).join()).not.toContain('private');
  });

  it('tells every one of more turns than it reads at once, in order', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await quiet();
    built.close();
    const em = orm.em.fork();
    const count = 230;
    let seq = await em.count(Item, { runId });
    const rows = Array.from({ length: count }, (_, index) => [
      { kind: 'message', role: 'assistant', payload: { text: `n${index}` } },
      { kind: 'turn_complete', role: null, payload: {} },
      {
        kind: 'turn_complete',
        role: null,
        payload: { stopReason: 'team_completed' },
      },
    ]).flat();
    for (const { kind, role, payload } of [
      ...rows,
      { kind: 'error', role: null, payload: { message: 'out of money' } },
    ]) {
      em.persist(
        Object.assign(new Item(), {
          runId,
          seq: seq++,
          kind,
          role,
          memberId: null,
          payload: JSON.stringify(payload),
        } as Item),
      );
    }
    await em.flush();
    await em.nativeUpdate(Run, { id: runId }, { status: 'failed' });
    await restarted(built);
    await said('out of money');
    expect(shownIn(ts)).toEqual([
      ...Array.from({ length: count }, (_, index) => `n${index}`),
      expect.stringContaining('out of money'),
    ]);
  }, 30_000);
});

describe('R1: a thread belongs to the rule that opened it', () => {
  it.each(['made anew for another project', 'moved to another place'])(
    'takes no reply and no press once the rule was %s',
    async (how) => {
      const built = await ready();
      const { runId, ts } = await chatFromSlack(built);
      const { respond } = ask(built, runId);
      announce(built, runId);
      const card = await said('pnpm test');
      const [rule] = await built.triggers.list();
      const other = await otherProject();
      if (how === 'moved to another place') {
        await built.triggers.update(rule!.id, {
          place: 'C1',
          placeName: '#dev',
        });
      } else {
        await built.triggers.remove(rule!.id);
      }
      await built.triggers.create({ ...RULE, projectId: other.id });

      slack.press(OWNER, card, 'geniro:allow');
      slack.write(OWNER, 'go on', { threadTs: ts });
      await heardOut();
      await quiet();
      expect(respond).not.toHaveBeenCalled();
      expect(built.sendMessage).not.toHaveBeenCalled();

      slack.write(OWNER, 'start anew');
      const start = await dueStart(built);
      expect(start.folder).toBe(other.folder);
    },
  );
});

describe('N1: a team whose file is gone', () => {
  it('takes no reply and no press in the threads it opened', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    const { respond } = ask(built, runId);
    announce(built, runId);
    const card = await said('pnpm test');
    library.splice(0, 1);
    slack.press(OWNER, card, 'geniro:allow');
    slack.write(OWNER, 'go on', { threadTs: ts });
    slack.write(OWNER, 'start anew');
    await heardOut();
    await quiet();
    expect(respond).not.toHaveBeenCalled();
    expect(built.sendMessage).not.toHaveBeenCalled();
    expect(await built.chats.due()).toEqual([]);
    expect(await states()).toEqual(['delivered']);
  });
});

describe('N4: two calls Slack holds back at once', () => {
  it('waits for the longer of the two, whichever answer comes last', async () => {
    const answers: ((error: SlackApiError) => void)[] = [];
    const call = vi.fn(
      () =>
        new Promise<never>((_resolve, reject) => {
          answers.push(reject);
        }),
    );
    const port = new SlackPort(
      { post: call } as unknown as SlackApiClient,
      'T1',
      'UBOT',
      'xoxb-any',
      () => {},
    );
    const thread = { placeId: 'D1', rootId: '1' };
    const note = { kind: 'note', text: 'hello' } as const;
    const both = [port.post(thread, note), port.post(thread, note)];
    answers[0]!(new SlackApiError('ratelimited', true, HOUR_MS));
    answers[1]!(new SlackApiError('ratelimited', true, 0));
    await Promise.allSettled(both);
    await expect(port.post(thread, note)).rejects.toMatchObject({
      passing: true,
    });
    expect(call).toHaveBeenCalledTimes(2);
  });
});

describe('M1: Slack asked to wait', () => {
  it('asks it nothing sooner, whatever happens meanwhile', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    slack.mishaps.set('chat.postMessage', 'busy');
    await answer(built, runId, 'First done');
    await vi.waitFor(() => {
      expect(slack.mishaps.size).toBe(0);
    });
    await quiet();
    const asked = slack.asked.get('chat.postMessage');
    announce(built, runId);
    slack.write(OWNER, 'and the logout', { threadTs: ts });
    await vi.waitFor(() => {
      expect(built.sendMessage).toHaveBeenCalledOnce();
    });
    await finish(built, runId);
    await quiet();
    expect(slack.asked.get('chat.postMessage')).toBe(asked);
  });
});

describe('M5: Geniro stops while the tokens are being replaced', () => {
  it.each([1, 2])(
    'comes back as one app, its tokens and its name together (after write %i)',
    async (after) => {
      const built = await ready();
      await chatFromSlack(built);
      let writes = 0;
      const dying = (owner: object, method: string): void => {
        const methods = owner as Record<
          string,
          (...args: unknown[]) => Promise<unknown>
        >;
        const original = methods[method]!.bind(owner);
        vi.spyOn(methods, method).mockImplementation(async (...args) => {
          if (writes >= after) {
            return never;
          }
          writes += 1;
          await original(...args);
          return writes >= after ? never : undefined;
        });
      };
      dying(built.connections, 'save');
      dying(built.secrets, 'write');
      void built.connection.connect(OTHER_TOKENS);
      await vi.waitFor(() => {
        expect(writes).toBe(after);
      });
      await quiet();
      const again = await restarted(built);
      expect((await again.connection.status()).botName).toBe('geniro2');
      expect(await orm.em.fork().count(TriggerThread, {})).toBe(0);
      slack.write(OWNER, 'still there?');
      await dueStart(again);
    },
  );

  it('asks for the tokens again when Geniro stopped before the first ones were kept', async () => {
    const built = daemon();
    vi.spyOn(built.secrets, 'write').mockReturnValue(never);
    void built.connection.connect(TOKENS);
    await vi.waitFor(() => {
      expect(built.secrets.write).toHaveBeenCalled();
    });
    built.close();
    const again = daemon();
    again.connection.onApplicationBootstrap();
    await vi.waitFor(async () => {
      expect((await again.connection.status()).state).toBe('failed');
    });
    const { code } = await again.connection.connect(TOKENS);
    await connected(again);
    expect(code).not.toBeNull();
  });
});
