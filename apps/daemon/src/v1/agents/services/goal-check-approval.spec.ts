import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout } from 'node:timers/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  lendSink,
  MEMBER_ID,
  policyAdapter,
  RUN_ID as RUN,
  type SinkOptions,
} from '../../mcp/code-mode/__tests__/execute-harness';
import { GoalCommandPolicy } from '../../mcp/code-mode/goal-command-policy';
import type { McpCallContext } from '../../mcp/mcp.types';
import { GoalsTool } from '../../mcp/tools/goals/goals.tool';
import { Run } from '../../runs/entity/run.entity';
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
import type { AgentAdapterRegistry } from './agent-adapter.registry';
import { CodeModeBroker } from './code-mode.broker';
import { GoalCardsService } from './goal-cards.service';
import { GoalWritersBroker } from './goal-writers.broker';
import type { ProfileIdentityService } from './profile-identity.service';

const DENYING_HOOK = [
  {
    command: 'echo "not here" >&2; exit 2',
    timeoutMs: 5000,
    env: {},
    source: 'settings.json',
    toolName: 'Bash',
  },
];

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
  let goalCards: GoalCardsService;
  let spawned: string[];
  /** The agent's CLI as it is with no turn of the run to ask. */
  let standing: SinkOptions;
  const cards = new Map<
    string,
    { card: DeferredCard; respond: DeferredCardResponder }
  >();
  const verdicts: { id: string; allow: boolean }[] = [];
  /** What each card's transcript row shows, which a restart keeps. */
  const drawn = new Map<string, unknown>();
  /** Between the user's press and what comes of it. */
  let asAnswered: () => Promise<unknown>;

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
    drawn.clear();
    asAnswered = async () => undefined;
    spawned = [];
    standing = {};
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
      new GoalCommandPolicy(
        codeMode,
        db.processes,
        db.checks,
        db.runDao,
        db.em,
        {
          all: () => new Map([['claude', policyAdapter(standing)]]),
        } as unknown as AgentAdapterRegistry,
      ),
    );
    goalCards = cardsService();
    goalCards.onModuleInit();
  });

  const cardsService = (): GoalCardsService => {
    const service = new GoalCardsService(
      db.em,
      db.goals,
      db.checks,
      db.runDao,
      {
        rowsOfKinds: async () => [],
        rowsByPayloadId: async (
          _runId: string,
          _kinds: unknown,
          ids: readonly string[],
        ) =>
          [...drawn]
            .filter(([id]) => ids.includes(id))
            .map(([id, input]) => ({ payload: JSON.stringify({ id, input }) })),
      } as unknown as ItemDao,
      db.wakeBus,
      {
        ownedIdsOf: async (ids: readonly string[]) => [...ids],
      } as unknown as ProfileIdentityService,
    );
    service.useHost('chat', {
      raiseOwnedCard: async (_runId, id, card, respond) => {
        drawn.set(id, card.input);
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
        await asAnswered();
      },
    });
    return service;
  };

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

      expect((card.input as GoalCheckCardInput).commands).toEqual([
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

  it('asks for a command set in auto once the chat has left auto, and starts it only on the user’s word', async () => {
    turn({ mode: 'auto' });
    await addGoal(touching());
    turn({ mode: 'ask' });

    expect((await complete('g1')).text).toContain('"waiting_for_user":true');
    const { respond } = await oneCard();
    expect(spawned).toEqual([]);

    respond(true);
    await vi.waitFor(() => expect(db.wakes).toHaveLength(1));
    expect(db.wakes[0]!.prompt).toContain('g1: the check passed');
    db.deliver();
    turn({ mode: 'plan' });
    db.code.tree = 'tree-2';
    expect((await complete('g1')).text).toContain('"result":"passed"');
    expect(spawned).toHaveLength(2);
  });

  it('starts no command the user allowed once the CLI’s own rule denies it, for the agent and for Run check', async () => {
    turn({ mode: 'ask' });
    await addGoal(touching());
    await complete('g1');
    (await oneCard()).respond(true);
    await vi.waitFor(() => expect(db.wakes).toHaveLength(1));
    db.deliver();
    turn({ mode: 'ask', rules: rulesOf('deny', 'touch') });
    db.code.tree = 'tree-2';

    const again = await complete('g1');
    expect(again.text).toContain('"result":"could_not_start"');
    expect(again.text).toContain('refused');
    okGoals(await db.runForUser(RUN, 'g1'));
    await vi.waitFor(() => expect(db.checks.isBusy(RUN)).toBe(false));
    expect((await addGoal(touching(), {}, 'Another goal')).isError).toBe(true);

    expect(spawned).toHaveLength(1);
  });

  describe.each(['while the code is read', 'as the check is marked started'])(
    'when what allowed the command changes %s',
    (moment) => {
      const changeThen = (options: SinkOptions) => {
        if (moment === 'while the code is read') {
          const read = db.code.read.bind(db.code);
          vi.spyOn(db.code, 'read').mockImplementationOnce(async (...args) => {
            turn(options);
            return read(...args);
          });
          return;
        }
        const start = db.goals.startCheck.bind(db.goals);
        vi.spyOn(db.goals, 'startCheck').mockImplementationOnce(
          async (...args) => {
            const started = await start(...args);
            turn(options);
            return started;
          },
        );
      };

      it.each<[string, SinkOptions]>([
        ['the chat asks again', { mode: 'ask' }],
        [
          'a rule of the CLI denies it',
          { mode: 'auto', rules: rulesOf('deny', 'touch') },
        ],
        ['a hook of the CLI denies it', { mode: 'auto', hooks: DENYING_HOOK }],
      ])('starts no process once %s', async (_name, options) => {
        turn({ mode: 'auto' });
        await addGoal(touching());
        changeThen(options);

        const reply = await complete('g1');

        expect(reply.text).toContain('"result":"could_not_start"');
        expect(reply.text).toContain('changed while it was being prepared');
        expect(existsSync(marker())).toBe(false);
      });
    },
  );

  it('holds a command to the very rules that are compared again before its start', async () => {
    turn({ mode: 'auto' });
    await addGoal(touching());
    let reads = 0;
    turn({
      mode: 'auto',
      rules: () => rulesOf((reads += 1) === 2 ? 'allow' : 'deny', 'touch'),
    });

    expect((await complete('g1')).text).toContain('"result":"could_not_start"');
    expect(existsSync(marker())).toBe(false);
  });

  it.each([
    ['a rule that denies it appears', 'changed while it was being prepared'],
    ['its folder stops being a worktree of the chat', 'outside this chat'],
  ])(
    'starts no process once %s while the chat’s long history is read before the start',
    async (what, why) => {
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
      turn({ mode: 'auto' });
      expect((await addGoal(touching(), { folder: worktree })).isError).toBe(
        false,
      );
      let read = false;
      const code = db.code.read.bind(db.code);
      vi.spyOn(db.code, 'read').mockImplementation(async (...args) => {
        read = true;
        return code(...args);
      });
      db.history.reading = async () => {
        if (!read) {
          return;
        }
        await setTimeout(20);
        if (what.startsWith('a rule')) {
          turn({ mode: 'auto', rules: rulesOf('deny', 'touch') });
        } else if (existsSync(join(worktree, '.git'))) {
          git('worktree', 'remove', '--force', worktree);
          mkdirSync(worktree);
        }
      };

      const reply = await complete('g1');

      expect(reply.text).toContain('"result":"could_not_start"');
      expect(reply.text).toContain(why);
      expect(existsSync(marker())).toBe(false);
      rmSync(elsewhere, { recursive: true, force: true });
    },
  );

  it('proves nothing of the code from before a permission hook that wrote into it', async () => {
    const prepared = marker('prepared');
    vi.spyOn(db.code, 'read').mockImplementation(async (_run, folder) => ({
      stamp: {
        root: folder,
        sha: db.code.sha,
        tree: existsSync(prepared) ? 'with what the hook wrote' : 'as it was',
        branch: 'main',
        dirty: false,
      },
      note: null,
      touched: [],
    }));
    turn({ mode: 'auto' });
    const command = `rm '${prepared}'; ${touching()}`;
    await addGoal(command);
    turn({
      mode: 'auto',
      hooks: [{ ...DENYING_HOOK[0]!, command: `touch '${prepared}'` }],
    });

    const reply = await complete('g1');

    expect(existsSync(marker())).toBe(true);
    expect(reply.text).toContain('"result":"moved"');
    expect((await db.goal(RUN, 'g1')).status).toBe('open');
  });

  it.each([
    'at once',
    'while the answer waits for a card being drawn',
    'while the answer is written down',
  ])(
    'starts nothing for a card the user approved when they stop the chat %s',
    async (moment) => {
      turn({ mode: 'ask' });
      await addGoal(touching());
      await complete('g1');
      const { respond } = await oneCard();
      const stop = async () => db.checks.stopRun(RUN);
      if (moment === 'while the answer is written down') {
        asAnswered = stop;
      } else if (moment === 'while the answer waits for a card being drawn') {
        const standing = db.goals.cards.bind(db.goals);
        vi.spyOn(db.goals, 'cards').mockImplementationOnce(async (...args) => {
          respond(true);
          await stop();
          return standing(...args);
        });
        void goalCards.sync(RUN);
      }
      if (moment !== 'while the answer waits for a card being drawn') {
        respond(true);
      }
      if (moment === 'at once') {
        await stop();
      }

      await vi.waitFor(async () =>
        expect((await db.goal(RUN, 'g1')).check).toMatchObject({
          activity: 'none',
          lastAttempt: 'stopped',
        }),
      );
      expect(spawned).toEqual([]);
      expect(db.wakes).toEqual([]);
    },
  );

  it.each([
    ['rule', () => ({ rules: rulesOf('deny', 'touch') })],
    [
      'hook',
      () => ({
        hooks: DENYING_HOOK,
        startingHooks: { settings: [], plugins: [] },
      }),
    ],
  ] as const)(
    'holds Run check to a denying %s of the CLI with no turn of the chat to ask',
    async (_name, denying) => {
      await db.em
        .fork()
        .nativeUpdate(Run, { id: RUN }, { agentKind: 'claude' });
      okGoals(
        await db.goals.add(RUN, CHECK_USER, [
          { text: 'Typed', source: 'user', check: db.check(touching()) },
        ]),
      );
      Object.assign(standing, denying());

      okGoals(await db.runForUser(RUN, 'g1'));
      await vi.waitFor(async () =>
        expect((await db.goal(RUN, 'g1')).check?.lastAttempt).toBe(
          'could_not_start',
        ),
      );
      expect(existsSync(marker())).toBe(false);

      delete standing.rules;
      delete standing.hooks;
      okGoals(await db.runForUser(RUN, 'g1'));
      await vi.waitFor(() => expect(existsSync(marker())).toBe(true));
    },
  );

  it('allows only the commands the answered card showed: one that joined it meanwhile is asked for on its own', async () => {
    turn({ mode: 'ask' });
    await addGoal(touching('shown'));
    const { respond } = await oneCard();
    asAnswered = () => addGoal(touching('joined'), {}, 'Joined the card');

    respond(true);

    await vi.waitFor(() => {
      expect(verdicts).toHaveLength(1);
      expect(cards.size).toBe(1);
    });
    const [next] = [...cards.values()];
    expect(
      (next!.card.input as GoalCheckCardInput).commands.map(
        ({ command }) => command,
      ),
    ).toEqual([touching('joined')]);
    expect(
      (await db.goals.list(RUN))!.map(({ check }) => check?.approved),
    ).toEqual([true, false]);
  });

  it('puts a card up again after a restart when its row shows fewer commands than wait on it', async () => {
    turn({ mode: 'ask' });
    await addGoal(touching('a'));
    await oneCard();
    await addGoal(touching('b'), {}, 'Another');
    await vi.waitFor(() =>
      expect(
        [...cards.values()].map(
          ({ card }) => (card.input as GoalCheckCardInput).commands.length,
        ),
      ).toEqual([2]),
    );
    const [id, { card }] = [...cards][0]!;
    const { commands } = card.input as GoalCheckCardInput;
    drawn.set(id, { commands: commands.slice(0, 1) });
    cards.clear();

    await cardsService().rehydrate();

    expect([...cards.keys()]).not.toContain(id);
    expect(
      [...cards.values()].map(
        ({ card: up }) => (up.input as GoalCheckCardInput).commands.length,
      ),
    ).toEqual([2]);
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
      (card.input as GoalCheckCardInput).commands.map(({ goalId }) => goalId),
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
