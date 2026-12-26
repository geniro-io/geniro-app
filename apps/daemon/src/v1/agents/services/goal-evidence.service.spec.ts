import {
  linkSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ConflictException } from '@packages/common';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { GoalCommandPolicy } from '../../mcp/code-mode/goal-command-policy';
import type { McpCallContext } from '../../mcp/mcp.types';
import { GoalsTool } from '../../mcp/tools/goals/goals.tool';
import { Goal } from '../../runs/entity/goal.entity';
import { GoalCheck } from '../../runs/entity/goal-check.entity';
import {
  CHECK_AGENT,
  CHECK_USER,
  goalChecksDb,
  okGoals,
} from '../__tests__/goal-checks-db';
import {
  type GoalCheckDraft,
  type GoalCheckKind,
  type GoalShown,
  type RunGoalCheckInput,
  SINGLE_AGENT_NODE,
} from '../chat.types';
import { GoalsController } from '../controllers/goals.controller';
import { unprovenGoals } from '../utils/goal-check-rules';
import { threadOutcomeOf } from '../utils/run-goals';
import { AttachmentStoreService } from './attachment-store.service';
import type { ChatArtifactsService } from './chat-artifacts.service';
import type { CodeStampService } from './code-stamp.service';
import { GoalEvidenceService } from './goal-evidence.service';
import { GoalWritersBroker } from './goal-writers.broker';
import type { LocalFileService } from './local-file.service';
import { LocalImageService } from './local-image.service';

const RUN = '3f0c7a52-5b1e-4f7c-9a63-0d6f3f1f2b10';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
/** Another picture: the bytes after the header differ. */
const OTHER = Buffer.concat([PNG, Buffer.from('after')]);

/** From the agent's call to the user's press, both routes real. */
describe('a goal only the user confirms', () => {
  let dir: string;
  let files: string;
  let db: Awaited<ReturnType<typeof goalChecksDb>>;
  let store: AttachmentStoreService;
  let tool: GoalsTool;
  let routes: GoalsController;
  let page: NonNullable<GoalShown['page']>;

  /** The chat's folder alone: the temp folder this spec writes to is no root here. */
  const rootsOfRun = async (): Promise<string[]> => [dir];
  const shot = (): string => join(dir, 'shot.png');
  const call = async (args: Record<string, unknown>) => {
    const reply = await tool.call('goals', args, {
      runId: RUN,
      memberId: SINGLE_AGENT_NODE,
      conversationId: null,
      caller: '',
      requestId: 1,
      remote: false,
    } as unknown as McpCallContext);
    const [first] = reply.content;
    return {
      text: first !== undefined && 'text' in first ? String(first.text) : '',
      isError: reply.isError === true,
    };
  };
  const complete = (extra: Record<string, unknown> = {}) =>
    call({
      action: 'complete',
      id: 'g1',
      status: 'achieved',
      evidence: 'The new screen',
      ...extra,
    });
  const press = (
    shown: string | null | undefined,
    goalText = 'The screen is right',
    kind?: GoalCheckKind,
  ) =>
    db.goal(RUN, 'g1').then(({ check }) =>
      routes.close(RUN, 'g1', {
        status: 'achieved',
        evidence: 'The new screen',
        ...(shown === undefined
          ? {}
          : {
              seen: {
                text: goalText,
                kind: kind ?? check?.kind ?? 'command',
                shown,
              },
            }),
      }),
    );
  const shown = async (): Promise<GoalShown> => {
    const found = (await db.goal(RUN, 'g1')).check?.shown;
    if (found === undefined) {
      throw new Error('nothing is shown');
    }
    return found;
  };
  const kept = (): string[] => {
    try {
      return readdirSync(join(files, RUN));
    } catch {
      return [];
    }
  };
  const drafted = (kind: GoalCheckKind): GoalCheckDraft =>
    db.check('', { kind, timeoutMinutes: 10 });
  const addGoal = async (kind: GoalCheckKind): Promise<void> => {
    const reply = await call({
      action: 'add',
      goals: [
        { text: 'The screen is right', source: 'agent', check: { kind } },
      ],
    });
    expect(reply.isError).toBe(false);
  };

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'goal-shown-'));
    files = mkdtempSync(join(tmpdir(), 'goal-shown-files-'));
    writeFileSync(shot(), PNG);
    db = await goalChecksDb(dir);
    await db.seedRun(RUN);
    page = { artifactId: 'plan', version: 1, title: 'Plan' };
    store = new AttachmentStoreService({ root: files });
    const evidence = new GoalEvidenceService(
      db.goals,
      db.code as unknown as CodeStampService,
      new LocalImageService(db.runDao),
      { rootsOfRun } as unknown as LocalFileService,
      store,
      {
        read: async () => ({ artifacts: [page] }),
      } as unknown as ChatArtifactsService,
    );
    tool = new GoalsTool(
      db.goals,
      new GoalWritersBroker(),
      db.checks,
      {
        judgeSet: async () => ({ kind: 'allow' }),
      } as unknown as GoalCommandPolicy,
      evidence,
    );
    routes = new GoalsController(db.goals, db.checks, db.proofs, evidence);
  });

  afterEach(async () => {
    db.checks.stopRun(RUN);
    await db.registry.settled(RUN, 5_000);
    await db.goals.deliverChecks(RUN, new Set());
    await db.orm.close(true);
    rmSync(dir, { recursive: true, force: true });
    rmSync(files, { recursive: true, force: true });
  });

  it('a picture proves nothing until the user presses, and the press proves the goal', async () => {
    await addGoal('picture');

    const reply = await complete({ picture: shot() });

    expect(reply.isError).toBe(false);
    expect(reply.text).toContain('"waiting_for_user":true');
    expect(await db.goal(RUN, 'g1')).toMatchObject({
      status: 'open',
      check: { kind: 'picture', proven: false, activity: 'none' },
    });
    expect(db.notes).toMatchObject([
      { kind: 'confirm_asked', detail: 'The screen is right' },
    ]);
    const { id, picture, text } = await shown();
    expect([picture?.name, text]).toEqual(['shot.png', 'The new screen']);
    expect(store.read(RUN, picture!.attachmentId).bytes).toEqual(PNG);

    const { goals } = await press(id);

    expect(goals).toMatchObject([
      { status: 'achieved', closedBy: 'user', check: { proven: true } },
    ]);
    expect(threadOutcomeOf(null, goals)?.kind).toBe('success');
  });

  it('shows the picture as it was sent, whatever becomes of the file', async () => {
    await addGoal('picture');
    await complete({ picture: shot() });
    const { picture } = await shown();

    writeFileSync(shot(), OTHER);
    expect(store.read(RUN, picture!.attachmentId).bytes).toEqual(PNG);
    rmSync(shot());
    expect(store.read(RUN, picture!.attachmentId).bytes).toEqual(PNG);
  });

  it.each<[string, () => void, Record<string, string>]>([
    ['another picture', () => writeFileSync(shot(), OTHER), {}],
    ['other words', () => undefined, { evidence: 'Another screen' }],
  ])(
    'refuses a press on what the screen showed before %s',
    async (_name, swap, extra) => {
      await addGoal('picture');
      await complete({ picture: shot() });
      const before = await shown();
      swap();
      await complete({ picture: shot(), ...extra });
      const after = await shown();
      expect(after.id).not.toBe(before.id);
      expect(kept()).toEqual([after.picture!.attachmentId]);

      await expect(press(before.id)).rejects.toMatchObject({
        errorCode: 'GOAL_SHOWN_CHANGED',
      });
      for (const stale of [null, undefined]) {
        await expect(press(stale)).rejects.toBeInstanceOf(ConflictException);
      }
      expect(await db.goal(RUN, 'g1')).toMatchObject({
        status: 'open',
        check: { proven: false },
      });

      await press(after.id);
      expect((await db.goal(RUN, 'g1')).status).toBe('achieved');
    },
  );

  it('the same sent again is the same question: one copy, one line in the thread', async () => {
    await addGoal('picture');
    await complete({ picture: shot() });
    const first = await shown();

    const again = await complete({ picture: shot() });

    expect(again.text).toContain('"waiting_for_user":true');
    expect(await shown()).toEqual(first);
    expect(kept()).toEqual([first.picture!.attachmentId]);
    expect(db.notes).toHaveLength(1);
  });

  it('holds a page at the version shown, and refuses the press on an older one', async () => {
    await addGoal('page');
    await complete({ page: 'plan' });
    const before = await shown();
    expect(before.page).toEqual({ ...page });

    page = { ...page, version: 2 };
    expect((await shown()).page?.version).toBe(1);
    await complete({ page: 'plan' });

    await expect(press(before.id)).rejects.toMatchObject({
      errorCode: 'GOAL_SHOWN_CHANGED',
    });
    await press((await shown()).id);
    expect(await db.goal(RUN, 'g1')).toMatchObject({
      status: 'achieved',
      check: { shown: { page: { version: 2 } } },
    });
  });

  it('a newer version the agent did not show changes nothing: the press is for the one shown', async () => {
    await addGoal('page');
    await complete({ page: 'plan' });
    page = { ...page, version: 2 };

    await press((await shown()).id);

    expect(await db.goal(RUN, 'g1')).toMatchObject({
      status: 'achieved',
      check: { shown: { page: { version: 1 } } },
    });
  });

  it.each<GoalCheckKind>(['picture', 'person'])(
    'a goal by %s reworded since is not proven by a press on its old words',
    async (kind) => {
      await addGoal(kind);
      if (kind === 'picture') {
        await complete({ picture: shot() });
      }
      const id = (await db.goal(RUN, 'g1')).check?.shown?.id ?? null;
      const text = 'The screen is right on a phone';
      await routes.edit(RUN, 'g1', { text });

      await expect(press(id)).rejects.toMatchObject({
        errorCode: 'GOAL_SHOWN_CHANGED',
      });
      expect((await db.goal(RUN, 'g1')).status).toBe('open');

      await press(id, text);
      expect((await db.goal(RUN, 'g1')).status).toBe('achieved');
    },
  );

  it.each<[string, RunGoalCheckInput | null]>([
    ['a picture', { kind: 'picture' }],
    ['a page', { kind: 'page' }],
    ['a command', { command: 'true' }],
    ['nothing', null],
  ])(
    'a press on the user’s own decision proves no goal that is by %s since',
    async (_name, check) => {
      await addGoal('person');
      await routes.edit(RUN, 'g1', { check });

      await expect(
        press(null, 'The screen is right', 'person'),
      ).rejects.toMatchObject({ errorCode: 'GOAL_SHOWN_CHANGED' });
      expect((await db.goal(RUN, 'g1')).status).toBe('open');
    },
  );

  it.each<[string, () => string]>([
    ['another folder', () => join(files, 'private.png')],
    [
      'a link that leads out',
      () => {
        symlinkSync(join(files, 'private.png'), join(dir, 'link.png'));
        return 'link.png';
      },
    ],
    [
      'a hard link',
      () => {
        linkSync(join(files, 'private.png'), join(dir, 'hard.png'));
        return 'hard.png';
      },
    ],
  ])('shows no picture from %s', async (_name, name) => {
    writeFileSync(join(files, 'private.png'), PNG);
    await addGoal('picture');

    const reply = await complete({ picture: name() });

    expect(reply.isError).toBe(true);
    expect((await db.goal(RUN, 'g1')).check?.shown).toBeUndefined();
    expect(kept()).toEqual([]);
  });

  it('keeps a picture as what its bytes are, not as its name says', async () => {
    writeFileSync(join(dir, 'shot.jpg'), PNG);
    await addGoal('picture');

    await complete({ picture: 'shot.jpg' });

    expect((await shown()).picture).toMatchObject({
      mediaType: 'image/png',
      attachmentId: expect.stringMatching(/\.png$/),
    });
  });

  it('a decision of the user’s own needs no picture, and may be made before anybody asks', async () => {
    await addGoal('person');

    await press(null);

    expect(await db.goal(RUN, 'g1')).toMatchObject({
      status: 'achieved',
      closedBy: 'user',
    });
  });

  it.each<[GoalCheckKind, Record<string, unknown>, string]>([
    ['picture', {}, 'send "picture"'],
    ['picture', { page: 'plan' }, 'send "picture"'],
    ['page', { page: 'none' }, 'published no page'],
    ['person', { picture: 'shot.png' }, 'send no picture'],
    ['picture', { picture: 'gone.png' }, 'was not shown'],
    ['picture', { picture: 'note.png' }, 'holds no picture'],
    ['picture', { picture: 'note.txt' }, 'was not shown'],
  ])('a goal by %s with %o is refused', async (kind, sent, why) => {
    writeFileSync(join(dir, 'note.png'), 'not a picture');
    writeFileSync(join(dir, 'note.txt'), 'words');
    await addGoal(kind);

    const reply = await complete(sent);

    expect(reply.isError).toBe(true);
    expect(reply.text).toContain(why);
    expect((await db.goal(RUN, 'g1')).check?.shown).toBeUndefined();
    expect(kept()).toEqual([]);
  });

  it('a picture sent for any other goal is refused, never dropped', async () => {
    await call({
      action: 'add',
      goals: [{ text: 'The screen is right', source: 'agent' }],
    });

    const reply = await complete({ picture: shot() });

    expect(reply.isError).toBe(true);
    expect((await db.goal(RUN, 'g1')).status).toBe('open');
  });

  it('no other way of the agent’s proves it: each change waits on a card, and the goal stays', async () => {
    await addGoal('person');
    await complete();
    const ways = [
      { action: 'update', id: 'g1', check: null },
      { action: 'update', id: 'g1', check: { command: 'true' } },
      { action: 'update', id: 'g1', text: 'Something easier' },
      { action: 'remove', id: 'g1' },
      {
        action: 'complete',
        id: 'g1',
        status: 'dropped',
        evidence: 'not needed',
      },
    ];
    for (const way of ways) {
      const reply = await call(way);
      expect(reply.text).toContain('waiting_for_user: g1');
      const goal = await db.goal(RUN, 'g1');
      expect(goal).toMatchObject({
        text: 'The screen is right',
        status: 'open',
        check: { kind: 'person', proven: false },
      });
      await db.goals.answerChangeCard(
        RUN,
        goal.pendingChange!.requestId,
        false,
      );
    }
    for (const goals of [
      [{ text: 'The screen is right', source: 'agent' }],
      [{ text: 'Another goal', source: 'agent' }],
    ]) {
      await call({ action: 'set', goals });
      expect(await db.goal(RUN, 'g1')).toMatchObject({
        status: 'open',
        check: { kind: 'person' },
      });
    }
    await expect(
      db.goals.close(RUN, CHECK_AGENT, 'g1', 'achieved', 'done'),
    ).resolves.toMatchObject({ code: 'GOAL_NEEDS_USER' });
    await expect(
      db.checks.complete(RUN, CHECK_AGENT, 'g1', 'done', 0),
    ).resolves.toMatchObject({ outcome: { code: 'GOAL_NEEDS_USER' } });
    expect(
      await db.checks.runForUser(RUN, 'g1', { command: '', folder: db.folder }),
    ).toMatchObject({ code: 'GOAL_NO_CHECK' });
  });

  it('a set repeated keeps the one goal and what it shows, confirmed too', async () => {
    const goals = [
      {
        text: 'The screen is right',
        source: 'agent',
        check: { kind: 'picture' },
      },
    ];
    await call({ action: 'set', goals });
    await complete({ picture: shot() });
    const { id } = await shown();

    await call({ action: 'set', goals });
    expect((await shown()).id).toBe(id);
    await press(id);
    await call({ action: 'set', goals });

    expect(await db.goals.list(RUN)).toMatchObject([
      { id: 'g1', status: 'achieved', closedBy: 'user' },
    ]);
  });

  it('a restart and a Stop leave it waiting, with nothing running and nobody to wake', async () => {
    await addGoal('picture');
    await complete({ picture: shot() });
    const before = await db.goal(RUN, 'g1');

    db.checks.stopRun(RUN);
    await db.makeChecks().recover();

    expect(await db.goal(RUN, 'g1')).toEqual(before);
    expect(db.checks.isBusy(RUN)).toBe(false);
    expect(await db.goals.cards(RUN)).toEqual([]);
    expect([db.wakes, db.owed]).toEqual([[], []]);
  });

  it('reopened by the agent it must be shown again; by the user it still shows what it did', async () => {
    await addGoal('picture');
    await complete({ picture: shot() });
    const { id } = await shown();
    await press(id);

    okGoals(await db.goals.reopen(RUN, CHECK_USER, 'g1'));
    expect((await shown()).id).toBe(id);
    await press(id);
    okGoals(await db.goals.reopen(RUN, CHECK_AGENT, 'g1'));

    expect(await db.goal(RUN, 'g1')).toMatchObject({
      status: 'open',
      check: { kind: 'picture', proven: false },
    });
    await expect(shown()).rejects.toThrow('nothing is shown');
  });

  it('a decision outlives a change of the code, which only says so', async () => {
    await addGoal('picture');
    await complete({ picture: shot() });
    await press((await shown()).id);

    db.code.tree = 'tree-2';
    await db.proofs.refresh(RUN, true);

    const goal = await db.goal(RUN, 'g1');
    expect(goal).toMatchObject({
      status: 'achieved',
      check: { proof: 'stale', proven: true },
    });
    expect(goal.unprovenAtTurnEnd).toBeUndefined();
    expect(db.notes.map(({ kind }) => kind)).toEqual(['confirm_asked']);
  });

  it('a command that ran for it in an older build proves nothing, and the agent cannot use it', async () => {
    await addGoal('picture');
    const em = db.orm.em.fork();
    await em.nativeUpdate(
      GoalCheck,
      { runId: RUN },
      { result: 'passed', proof: 'current' },
    );
    await em.nativeUpdate(
      Goal,
      { runId: RUN },
      { status: 'achieved', closedBy: 'geniro' },
    );

    expect((await db.goal(RUN, 'g1')).check?.proven).toBe(false);
    expect(unprovenGoals((await db.goals.list(RUN)) ?? [])).toHaveLength(1);
    const reply = await complete({ picture: shot() });
    expect(reply.isError).toBe(true);
    expect((await db.goal(RUN, 'g1')).check?.proven).toBe(false);
  });

  it('a goal confirmed unasked keeps the code it was confirmed on', async () => {
    okGoals(
      await db.goals.add(RUN, CHECK_USER, [
        {
          text: 'The rollout is agreed',
          source: 'user',
          check: drafted('person'),
        },
      ]),
    );
    await press(null, 'The rollout is agreed');
    await expect
      .poll(async () => (await db.goal(RUN, 'g1')).check?.proof)
      .toBe('current');

    db.code.tree = 'tree-2';
    await db.proofs.refresh(RUN);

    expect((await db.goal(RUN, 'g1')).check).toMatchObject({
      proof: 'stale',
      proven: true,
    });
  });
});
