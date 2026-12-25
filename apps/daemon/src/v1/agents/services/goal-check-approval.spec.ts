import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  lendSink,
  MEMBER_ID,
  RUN_ID as RUN,
  type SinkOptions,
} from '../../mcp/code-mode/__tests__/execute-harness';
import { GoalCommandPolicy } from '../../mcp/code-mode/goal-command-policy';
import type { McpCallContext } from '../../mcp/mcp.types';
import { GoalsTool } from '../../mcp/tools/goals/goals.tool';
import { CHECK_USER, goalChecksDb, okGoals } from '../__tests__/goal-checks-db';
import type { ScriptPermissionRule } from '../adapters/adapter.types';
import { CODEX_SCRIPT_SHELL_REFUSAL } from '../adapters/codex/codex.const';
import {
  type ChatApprovalMode,
  type DeferredCard,
  type DeferredCardResponder,
  type GoalChangeCardInput,
  type GoalCheckCardInput,
} from '../chat.types';
import type { ItemDao } from '../dao/item.dao';
import { CodeModeBroker } from './code-mode.broker';
import { GoalCardsService } from './goal-cards.service';
import { GoalWritersBroker } from './goal-writers.broker';
import type { ProfileIdentityService } from './profile-identity.service';

/**
 * The commands an agent sets as checks, from the tool call to the process: the
 * tool, its policy, the cards, the queue and the shell are the real ones, and
 * a process is seen by the file its command writes.
 */
describe('permission for an agent’s check command', () => {
  let dir: string;
  let db: Awaited<ReturnType<typeof goalChecksDb>>;
  let tool: GoalsTool;
  let codeMode: CodeModeBroker;
  let spawned: string[];
  const cards = new Map<
    string,
    { card: DeferredCard; respond: DeferredCardResponder }
  >();
  const verdicts: { id: string; allow: boolean }[] = [];

  const marker = (name = 'ran') => join(dir, name);
  const touching = (name = 'ran') => `touch '${marker(name)}'`;

  const call = async (args: Record<string, unknown>) => {
    const reply = await tool.call('goals', args, {
      runId: RUN,
      memberId: MEMBER_ID,
      conversationId: null,
      caller: MEMBER_ID,
      requestId: 1,
      remote: false,
    } as unknown as McpCallContext);
    const [first] = reply.content;
    return {
      text: first !== undefined && 'text' in first ? String(first.text) : '',
      isError: reply.isError === true,
    };
  };
  const addGoal = (
    command: string,
    extra: Record<string, unknown> = {},
    text = 'Tests pass',
  ) =>
    call({
      action: 'add',
      goals: [{ text, source: 'agent', check: { command, ...extra } }],
    });
  const complete = (id: string) =>
    call({
      action: 'complete',
      id,
      status: 'achieved',
      evidence: 'all green',
    });
  const turn = (options: SinkOptions) => {
    lendSink(codeMode, { folder: db.folder, ...options });
    expect(codeMode.sinkFor(RUN, MEMBER_ID)?.policy(MEMBER_ID).mode).toBe(
      options.mode,
    );
  };
  const oneCard = async () => {
    await vi.waitFor(() => expect(cards.size).toBe(1));
    return [...cards.values()][0]!;
  };

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'goal-approval-'));
    db = await goalChecksDb(dir);
    await db.seedRun(RUN);
    cards.clear();
    verdicts.length = 0;
    spawned = [];
    const track = db.processes.register.bind(db.processes);
    vi.spyOn(db.processes, 'register').mockImplementation((...args) => {
      spawned.push(String(args[0]));
      return track(...args);
    });
    codeMode = new CodeModeBroker();
    tool = new GoalsTool(
      db.goals,
      new GoalWritersBroker(),
      db.checks,
      new GoalCommandPolicy(codeMode, db.processes),
    );
    const goalCards = new GoalCardsService(
      db.em,
      db.goals,
      db.checks,
      db.runDao,
      { rowsOfKinds: async () => [] } as unknown as ItemDao,
      db.wakeBus,
      {
        ownedIdsOf: async (ids: readonly string[]) => [...ids],
      } as unknown as ProfileIdentityService,
    );
    goalCards.useHost('chat', {
      raiseOwnedCard: async (_runId, id, card, respond) => {
        cards.set(id, { card, respond });
      },
      trackOwnedCard: (_runId, id, card, respond) => {
        cards.set(id, { card, respond });
      },
      retireOwnedCard: async (_runId, id) => {
        cards.delete(id);
      },
      recordOwnedCardVerdict: async (_runId, id, allow) => {
        cards.delete(id);
        verdicts.push({ id, allow });
      },
    });
    goalCards.onModuleInit();
  });

  afterEach(async () => {
    db.checks.stopRun(RUN);
    await db.registry.settled(RUN, 5_000);
    await db.goals.deliverChecks(RUN, new Set());
    await db.orm.close(true);
    rmSync(dir, { recursive: true, force: true });
  });

  it.each<[string, SinkOptions]>([
    ['ask', { mode: 'ask' }],
    ['acceptEdits', { mode: 'acceptEdits' }],
    ['autoReview', { mode: 'autoReview' }],
    ['plan', { mode: 'plan' }],
    ['a read-only run', { mode: 'auto', readOnly: true }],
    [
      'Codex outside auto',
      { mode: 'ask', shellRefusal: CODEX_SCRIPT_SHELL_REFUSAL },
    ],
    [
      'permission rules nobody can read',
      {
        mode: 'auto',
        rules: () => {
          throw new Error('settings.json is not JSON');
        },
      },
    ],
  ])(
    'starts no process in %s before the user answers the card, and the same command after it',
    async (_name, options) => {
      turn(options);

      expect((await addGoal(touching())).isError).toBe(false);
      expect((await complete('g1')).text).toContain('"waiting_for_user":true');
      const { card, respond } = await oneCard();

      expect((card.input as unknown as GoalCheckCardInput).commands).toEqual([
        {
          goalId: 'g1',
          goalText: 'Tests pass',
          command: touching(),
          folder: db.folder,
          timeoutMinutes: 10,
        },
      ]);
      expect(spawned).toEqual([]);
      expect(existsSync(marker())).toBe(false);

      respond(true);
      await vi.waitFor(() => expect(db.wakes).toHaveLength(1));
      expect(existsSync(marker())).toBe(true);
      expect(spawned).toHaveLength(1);
      expect(db.wakes[0]!.prompt).toContain('g1: the check passed');
    },
  );

  it('starts at once in auto, with no card', async () => {
    turn({ mode: 'auto' });
    await addGoal(touching());

    expect((await complete('g1')).text).toContain('"result":"passed"');

    expect(existsSync(marker())).toBe(true);
    expect(cards.size).toBe(0);
  });

  it('starts at once where the CLI’s own rule allows the command', async () => {
    turn({ mode: 'ask', rules: rulesOf('allow', 'touch') });
    await addGoal(touching());

    expect((await complete('g1')).text).toContain('"result":"passed"');
    expect(cards.size).toBe(0);
  });

  it('refuses a command the CLI’s own rule denies, in every mode, and writes no goal', async () => {
    for (const mode of ['ask', 'auto', 'plan'] as ChatApprovalMode[]) {
      turn({ mode, rules: rulesOf('deny', 'touch') });
      const reply = await addGoal(touching());
      expect(reply.isError).toBe(true);
      expect(reply.text).toContain('the check command was refused');
    }

    expect(await db.goals.list(RUN)).toEqual([]);
    expect(spawned).toEqual([]);
    expect(cards.size).toBe(0);
  });

  it('runs the allowed command again without asking, and asks for another one or another folder', async () => {
    turn({ mode: 'ask' });
    await addGoal(touching());
    await complete('g1');
    (await oneCard()).respond(true);
    await vi.waitFor(() => expect(db.wakes).toHaveLength(1));
    db.deliver();

    db.code.tree = 'tree-2';
    expect((await complete('g1')).text).toContain('"result":"passed"');
    await addGoal(touching(), {}, 'The same command proves another goal');
    expect((await complete('g2')).text).toContain('"result":"passed"');
    expect(cards.size).toBe(0);

    await addGoal(touching('other'), {}, 'Another command');
    expect((await complete('g3')).text).toContain('"waiting_for_user":true');
    await vi.waitFor(() => expect(cards.size).toBe(1));
    mkdirSync(join(dir, 'packages'));
    await addGoal(touching(), { folder: 'packages' }, 'Another folder');
    expect((await complete('g4')).text).toContain('"waiting_for_user":true');
    expect(existsSync(marker('other'))).toBe(false);
  });

  it('puts every command of one call on one card, and one No takes the checks off and tells the agent', async () => {
    turn({ mode: 'ask' });
    await call({
      action: 'set',
      goals: ['a', 'b'].map((name) => ({
        text: `Goal ${name}`,
        source: 'agent',
        check: { command: touching(name) },
      })),
    });
    await complete('g1');
    const { card, respond } = await oneCard();
    expect(
      (card.input as unknown as GoalCheckCardInput).commands.map(
        ({ goalId }) => goalId,
      ),
    ).toEqual(['g1', 'g2']);

    respond(false);

    await vi.waitFor(() => expect(db.wakes).toHaveLength(1));
    const goals = (await db.goals.list(RUN))!;
    expect(goals.map(({ status, check }) => [status, check])).toEqual([
      ['open', undefined],
      ['open', undefined],
    ]);
    expect(db.wakes[0]!.prompt).toContain('did not allow');
    expect(spawned).toEqual([]);
  });

  it('never runs what a change card would put in place of the user’s command before it is accepted', async () => {
    turn({ mode: 'auto' });
    okGoals(
      await db.goals.add(RUN, CHECK_USER, [
        {
          text: 'All payment tests pass',
          source: 'user',
          check: db.check('exit 1'),
        },
      ]),
    );

    const reply = await call({
      action: 'update',
      id: 'g1',
      check: { command: touching() },
    });
    expect(reply.isError).toBe(false);
    const { card, respond } = await oneCard();
    expect(card.input).toMatchObject({
      why: 'typed',
      before: { check: { command: 'exit 1' } },
      after: { check: { command: touching() } },
    } satisfies Partial<Record<keyof GoalChangeCardInput, unknown>>);
    expect((await complete('g1')).text).toContain('"result":"failed"');
    expect(existsSync(marker())).toBe(false);

    respond(false);
    await vi.waitFor(() => expect(verdicts).toHaveLength(1));
    expect((await db.goal(RUN, 'g1')).check?.command).toBe('exit 1');
  });

  it('takes no “never out of date” mark from an agent', async () => {
    turn({ mode: 'auto' });

    const reply = await addGoal('true', { neverStale: true });

    expect(reply.isError).toBe(true);
    expect(await db.goals.list(RUN)).toEqual([]);
  });

  function rulesOf(kind: 'allow' | 'deny', command: string) {
    const rule: ScriptPermissionRule = {
      kind: 'command',
      match: 'prefix',
      command,
    };
    return {
      allow: kind === 'allow' ? [rule] : [],
      ask: [],
      deny: kind === 'deny' ? [rule] : [],
    };
  }
});
