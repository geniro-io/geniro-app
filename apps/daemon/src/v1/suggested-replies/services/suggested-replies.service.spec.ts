import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import { profileOwning } from '../../agents/__tests__/fake-profile-identity';
import { tempDir } from '../../agents/__tests__/temp-dir';
import type {
  AgentCommandOptions,
  AgentPlainAnswer,
  AgentPlainAskInput,
} from '../../agents/adapters/adapter.types';
import { readCodexExecAnswer } from '../../agents/adapters/codex/utils/codex-exec.utils';
import type { RunAwaiting, SideSpend } from '../../agents/chat.types';
import { ItemDao } from '../../agents/dao/item.dao';
import { NodeStateDao } from '../../agents/dao/node-state.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AccountSignIns } from '../../agents/services/account-sign-ins.service';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import type { ApprovalRegistry } from '../../agents/services/approval-registry';
import type { ConfigDirPinService } from '../../agents/services/config-dir-pin.service';
import type { EffortsService } from '../../agents/services/efforts.service';
import { ItemCallIndexService } from '../../agents/services/item-call-index.service';
import type { ModelVocabularyStore } from '../../agents/services/model-vocabulary.store';
import type { ModelsService } from '../../agents/services/models.service';
import { ThreadExcerptService } from '../../agents/services/thread-excerpt.service';
import { ANSWERED_ANOTHER_CHAT } from '../../agents/utils/thread-excerpt';
import { backgroundServices } from '../../background-jobs/__tests__/background-services';
import { Item } from '../../runs/entity/item.entity';
import { NodeState } from '../../runs/entity/node-state.entity';
import { Run } from '../../runs/entity/run.entity';
import { AgentKind, type ItemKind } from '../../runs/runs.types';
import { UsageEventDao } from '../../stats/dao/usage-event.dao';
import { UsageEvent } from '../../stats/entity/usage-event.entity';
import { UsageEventBus } from '../../stats/services/usage-events.bus';
import { UsageRecorderService } from '../../stats/services/usage-recorder.service';
import { member, teamOf } from '../../teams/__tests__/team-builders';
import type { TeamExecutorService } from '../../teams/services/team-executor.service';
import { teamSnapshotOf } from '../../teams/utils/team-snapshot';
import { SuggestedReplyDayDao } from '../dao/suggested-reply-day.dao';
import { SuggestedReplyDay } from '../entity/suggested-reply-day.entity';
import type { SuggestedRepliesConfig } from '../suggested-replies.types';
import {
  ASKS_PER_DAY,
  RESTING_EVERY,
  SuggestedRepliesService,
  UNUSED_BEFORE_REST,
} from './suggested-replies.service';
import { SuggestedRepliesConfigService } from './suggested-replies-config.service';
import { SuggestedReplyThreadService } from './suggested-reply-thread.service';
import { SuggestedReplyWriterService } from './suggested-reply-writer.service';

vi.mock('../../agents/utils/executable-on-path', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  isExecutableOnPath: (binary: string) => installed.has(binary),
}));
const installed = vi.hoisted(() => new Set<string>());

const OWN = 'this-profile';
const RESETS = new Date(Date.now() + 3 * 24 * 60 * 60_000).toISOString();
const HAIKU: SuggestedRepliesConfig = {
  enabled: true,
  writer: 'chosen',
  chosen: {
    agent: AgentKind.Claude,
    model: 'haiku',
    effort: null,
    modelParameters: {},
    configDir: '/p/work',
  },
};
const tuned = (
  run: Partial<NonNullable<SuggestedRepliesConfig['chosen']>>,
): SuggestedRepliesConfig => ({
  ...HAIKU,
  chosen: { ...HAIKU.chosen!, ...run },
});
const usage = {
  costUsd: 0.0012,
  inputTokens: 1300,
  outputTokens: 15,
  contextModel: 'claude-haiku-5-5',
} as AgentPlainAnswer['usage'];
const answer = (text: string): AgentPlainAnswer => ({
  text,
  usage,
  failure: null,
});

describe('suggested replies (in-memory sqlite)', () => {
  let orm: MikroORM;
  let runs: RunDao;
  let items: ItemDao;
  let nodes: NodeStateDao;
  let days: SuggestedReplyDayDao;
  let config: SuggestedRepliesConfigService;
  let signIns: AccountSignIns;
  let writers: SuggestedReplyWriterService;
  let replies: SuggestedRepliesService;
  let bus: AgentEventBus;
  let spends: SideSpend[];
  let asked: ({
    agent: AgentKind;
    timeoutMs?: number;
  } & AgentPlainAskInput)[];
  let reply: () => Promise<AgentPlainAnswer>;
  let models: { id: string; label: string; resolvedModel?: string }[] | null;
  let planUse: number | null;
  let background: ReturnType<typeof backgroundServices>;
  let awaiting: RunAwaiting | null;
  let team: { rootsWorking: number; held: boolean };
  let pin: string | null;
  let seq: number;

  beforeAll(async () => {
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [Run, Item, NodeState, UsageEvent, SuggestedReplyDay],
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
    installed.clear();
    for (const agent of Object.values(AgentKind)) {
      installed.add(agent);
    }
    seq = 0;
    asked = [];
    spends = [];
    models = [{ id: 'haiku', label: 'Haiku 5.5' }];
    planUse = null;
    awaiting = null;
    pin = null;
    team = { rootsWorking: 0, held: false };
    reply = async () => answer('write the tests | 62');
    build();
    config.set(HAIKU);
    await chat();
    await said('user', 'Add CSV export');
    await said('assistant', 'Done. Tests next?');
  });

  afterEach(() => vi.useRealTimers());

  /** The services as one daemon launch holds them, over the same database. */
  function build(): void {
    const em = orm.em.fork() as EntityManager;
    items = new ItemDao(em);
    runs = new RunDao(em);
    nodes = new NodeStateDao(em);
    days = new SuggestedReplyDayDao(em);
    bus = new AgentEventBus();
    bus.allSideSpends().subscribe((spend) => spends.push(spend));
    signIns = new AccountSignIns();
    background = backgroundServices({
      signIns,
      planWindow: (configDir) =>
        planUse === null || configDir === '/p/spare'
          ? null
          : { label: 'Current week', percent: planUse, resetsAt: RESETS },
    });
    config = new SuggestedRepliesConfigService();
    const adapterOf = (agent: AgentKind) => ({
      getConfig: () => ({
        lightModel: { claude: 'haiku', codex: 'gpt-6-luna' }[agent as string],
        oneShotAskUnavailableReason:
          agent === AgentKind.Claude || agent === AgentKind.Codex
            ? null
            : 'cannot',
      }),
      askPlain: (input: AgentPlainAskInput, options?: AgentCommandOptions) => {
        asked.push({ agent, ...input, ...options });
        return reply();
      },
    });
    const adapters = {
      for: adapterOf,
      all: () =>
        new Map(
          Object.values(AgentKind).map((kind) => [kind, adapterOf(kind)]),
        ),
    } as unknown as AgentAdapterRegistry;
    const excerpts = new ThreadExcerptService(
      em,
      runs,
      items,
      new ItemCallIndexService(
        items,
        runs,
        em,
        join(tempDir('suggested-'), 'marker'),
      ),
    );
    writers = new SuggestedReplyWriterService(
      em,
      config,
      adapters,
      { answeredModels: () => models } as unknown as ModelsService,
      { onChanged: () => () => undefined } as unknown as ModelVocabularyStore,
      signIns,
      {
        forRun: () => (pin === null ? null : { effective: pin, source: '' }),
      } as unknown as ConfigDirPinService,
      items,
      nodes,
      background.accounts,
      background.standIns,
      background.registry,
    );
    writers.onModuleInit();
    replies = new SuggestedRepliesService(
      em,
      config,
      new SuggestedReplyThreadService(
        em,
        runs,
        profileOwning(OWN),
        { awaitingFor: () => awaiting } as unknown as ApprovalRegistry,
        {
          liveFactsOf: () => ({ rootsWorking: team.rootsWorking }),
          isLeadHeld: () => team.held,
        } as unknown as TeamExecutorService,
        excerpts,
      ),
      writers,
      excerpts,
      adapters,
      background.accounts,
      days,
      new UsageEventDao(em),
      bus,
      {
        accepts: (_agent: AgentKind, effort: string) => effort !== 'nonsense',
      } as unknown as EffortsService,
    );
    replies.onModuleInit();
  }

  async function chat(id = 'run-1', more: Partial<Run> = {}): Promise<void> {
    await runs.create({
      id,
      status: 'completed',
      agentKind: AgentKind.Claude,
      model: 'opus',
      configDir: '/p/own',
      profileId: OWN,
      cwd: '/work',
      ...more,
    });
  }

  async function row(
    kind: ItemKind,
    payload: Record<string, unknown>,
    extra: { role?: Item['role']; memberId?: string; runId?: string } = {},
  ): Promise<void> {
    seq += 1;
    await items.create({
      runId: extra.runId ?? 'run-1',
      seq,
      kind,
      role: extra.role ?? null,
      memberId: extra.memberId ?? null,
      inCall: '',
      payload: JSON.stringify(payload),
    });
  }

  const said = (
    role: 'user' | 'assistant',
    text: string,
    extra: { memberId?: string; runId?: string } = {},
  ) => row('message', { text }, { role, ...extra });

  const change = (fields: Partial<Run>, id = 'run-1') =>
    orm.em.fork().nativeUpdate(Run, { id }, fields);

  const reason = async (runId = 'run-1') =>
    (await replies.suggest(runId)).reason;

  it('asks the chosen model once for an answer, however many devices ask and however often', async () => {
    const [mac, phone] = await Promise.all([
      replies.suggest('run-1'),
      replies.suggest('run-1'),
    ]);
    expect(mac).toMatchObject({
      status: 'ready',
      text: 'write the tests',
      reason: null,
      afterSeq: 2,
    });
    expect(phone).toEqual(mac);
    await expect(replies.suggest('run-1')).resolves.toEqual(mac);
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({
      agent: 'claude',
      model: 'haiku',
      configDir: '/p/work',
    });
    expect(asked[0]!.prompt).toContain('Assistant: Done. Tests next?');

    await said('user', 'Yes');
    await said('assistant', 'Tests are green');
    await replies.suggest('run-1');
    expect(asked).toHaveLength(2);
  });

  it('files the spend apart from any turn, and leaves the thread as it stood', async () => {
    const before = await orm.em.fork().findOneOrFail(Run, 'run-1');
    await replies.suggest('run-1');
    expect(spends).toEqual([
      expect.objectContaining({
        purpose: 'suggested_reply',
        runId: 'run-1',
        agentKind: 'claude',
        model: 'claude-haiku-5-5',
        usage,
      }),
    ]);
    const after = await orm.em.fork().findOneOrFail(Run, 'run-1');
    expect({ ...after }).toEqual({ ...before });
  });

  it.each<[string, () => Promise<unknown>]>([
    ['working', () => change({ status: 'running' })],
    ['failed', () => change({ status: 'failed' })],
    ['stopped', () => change({ status: 'cancelled' })],
    ['archived', () => change({ archivedAt: new Date() })],
    ['foreign_run', () => change({ profileId: 'another' })],
    ['hidden_run', () => change({ analysisPurpose: 'lessons' })],
    ['card_open', async () => (awaiting = 'question')],
    ['no_answer_yet', () => said('user', 'And one more thing')],
    ['near_limit', async () => (planUse = 90)],
    ['off', async () => config.set({ ...HAIKU, enabled: false })],
    ['no_model', async () => config.set({ ...HAIKU, writer: null })],
    [
      'no_model',
      async () =>
        config.set({ ...HAIKU, chosen: { ...HAIKU.chosen!, model: null } }),
    ],
    ['model_missing', async () => (models = [{ id: 'sonnet', label: '' }])],
    ['signed_out', async () => signIns.lapsedOn(AgentKind.Claude, '/p/work')],
    ['not_installed', async () => installed.delete('claude')],
  ])('asks no model while a thread or its writer is %s', async (why, set) => {
    await set();
    await expect(replies.suggest('run-1')).resolves.toMatchObject({
      status: 'none',
      text: null,
      reason: why,
    });
    expect(asked).toEqual([]);
  });

  it.each<[string, () => void]>([
    ['a model list nobody has read', () => (models = null)],
    ['an empty one', () => (models = [])],
    ['a limit below 90 percent', () => (planUse = 89)],
  ])('still asks over %s', async (_what, set) => {
    set();
    await expect(replies.suggest('run-1')).resolves.toMatchObject({
      status: 'ready',
    });
  });

  it('drops an answer that lands after the user wrote or switched the feature off', async () => {
    reply = async () => {
      await said('user', 'Actually, stop');
      return answer('write the tests | 62');
    };
    await expect(reason()).resolves.toBe('no_answer_yet');
    await said('assistant', 'Stopped');
    reply = async () => {
      config.set({ ...HAIKU, enabled: false });
      return answer('write the tests | 62');
    };
    await expect(reason()).resolves.toBe('off');
  });

  it('offers nothing after the user answers another chat’s question, until this agent writes again', async () => {
    await replies.suggest('run-1');
    await row('approval_request', {
      id: 'thread_question#1',
      toolName: 'thread_question',
      input: {
        threadRunId: 'run-2',
        questions: [{ question: 'Merge the fix?' }],
      },
    });
    const verdict = {
      id: 'thread_question#1',
      allow: true,
      answer: 'Merge it',
    };
    await row('approval_verdict', { ...verdict, outcome: 'waiting' });
    await expect(replies.suggest('run-1')).resolves.toMatchObject({
      status: 'none',
      text: null,
      reason: 'no_answer_yet',
    });
    expect(asked).toHaveLength(1);

    await said('assistant', 'The other chat goes on');
    await row('approval_verdict', { ...verdict, outcome: 'delivered' });
    await expect(reason()).resolves.toBeNull();
    expect(asked[1]!.prompt).toContain(ANSWERED_ANOTHER_CHAT);
    expect(asked[1]!.prompt).not.toContain('Merge');
  });

  it('still offers a reply once another chat’s question the user asked back about stands again', async () => {
    const relayed = (id: string, input: Record<string, unknown>) =>
      row('approval_request', { id, toolName: 'thread_question', input });
    await relayed('c1', { threadRequestId: 'q1' });
    await row('approval_verdict', {
      id: 'c1',
      allow: true,
      answer: 'What is it?',
    });
    await expect(reason()).resolves.toBe('no_answer_yet');

    await relayed('c2', {
      threadRequestId: 'q2',
      askedBack: { reply: 'A check.', requestId: 'q1' },
    });
    await expect(reason()).resolves.toBeNull();
    expect(asked.at(-1)!.prompt).not.toContain(ANSWERED_ANOTHER_CHAT);
  });

  it.each<[string, string, Record<string, unknown>]>([
    ['this chat’s own card', 'AskUserQuestion', {}],
    [
      'a card of another chat the manager passed their words to',
      'thread_question',
      { via: 'manager', userWords: 'go on' },
    ],
  ])(
    'still offers a reply after an answer on %s',
    async (_what, toolName, spoken) => {
      await row('approval_request', { id: 'c1', toolName });
      await row('approval_verdict', { id: 'c1', allow: true, ...spoken });
      await expect(reason()).resolves.toBeNull();
    },
  );

  it.each(['used', 'dismissed'] as const)(
    'tells every device that a reply was %s, and nothing of one only shown',
    async (outcome) => {
      const closed: string[] = [];
      bus.allSuggestedRepliesClosed().subscribe(({ id }) => closed.push(id));
      const { id } = await replies.suggest('run-1');
      await replies.report('run-1', id!, 'shown');
      expect(closed).toEqual([]);
      await replies.report('run-1', id!, outcome);
      await replies.report('run-1', id!, outcome);
      expect(closed).toEqual([id]);
    },
  );

  it('keeps a held reply back while its writer cannot be asked, and serves it again once it can', async () => {
    const first = await replies.suggest('run-1');
    await expect(replies.suggest('run-1')).resolves.toEqual(first);

    signIns.lapsedOn(AgentKind.Claude, '/p/work');
    await expect(replies.suggest('run-1')).resolves.toMatchObject({
      status: 'none',
      text: null,
      reason: 'signed_out',
    });
    signIns.signedIn(AgentKind.Claude, '/p/work');
    await expect(replies.suggest('run-1')).resolves.toEqual(first);

    config.set({ ...HAIKU, chosen: null });
    await expect(replies.suggest('run-1')).resolves.toMatchObject({
      status: 'none',
      text: null,
      reason: 'no_model',
    });
    config.set(HAIKU);
    await expect(replies.suggest('run-1')).resolves.toEqual(first);
    expect(asked).toHaveLength(1);
  });

  it('asks the model chosen since, never serving what another one wrote', async () => {
    models = [
      { id: 'haiku', label: 'Haiku 5.5' },
      { id: 'sonnet', label: 'Sonnet 5.6' },
    ];
    const first = await replies.suggest('run-1');
    config.set({
      ...HAIKU,
      chosen: { ...HAIKU.chosen!, model: 'sonnet' },
    });
    reply = async () => answer('ship it | 70');
    const [mac, phone] = await Promise.all([
      replies.suggest('run-1'),
      replies.suggest('run-1'),
    ]);
    expect(mac).toMatchObject({ status: 'ready', text: 'ship it' });
    expect(mac.id).not.toBe(first.id);
    expect(phone).toEqual(mac);
    expect(asked.map(({ model }) => model)).toEqual(['haiku', 'sonnet']);
  });

  it('takes back a dismissed or used reply on every device, and counts each outcome once', async () => {
    const { id } = await replies.suggest('run-1');
    const tell = (outcome: 'shown' | 'used' | 'sent_as_is') =>
      replies.report('run-1', id!, outcome);
    await expect(tell('shown')).resolves.toEqual({ counted: true });
    await expect(tell('shown')).resolves.toEqual({ counted: false });
    await expect(tell('used')).resolves.toEqual({ counted: true });
    await expect(tell('sent_as_is')).resolves.toEqual({ counted: true });
    await expect(reason()).resolves.toBe('dismissed');
    await expect(replies.report('run-1', 'sr_other', 'shown')).resolves.toEqual(
      { counted: false },
    );
    await orm.em.fork().insert(
      UsageEvent,
      Object.assign(new UsageEvent(), {
        runId: 'run-1',
        seq: -5,
        agentKind: 'claude',
        occurredAt: new Date(),
        purpose: 'suggested_reply',
        costUsd: 0.0012,
      }),
    );
    await expect(replies.figures()).resolves.toEqual({
      days: 30,
      written: 1,
      shown: 1,
      used: 1,
      sentAsIs: 1,
      costUsd: 0.0012,
      estimatedCostUsd: null,
      resting: false,
      unusedBeforeRest: UNUSED_BEFORE_REST,
    });
    expect(await orm.em.fork().find(SuggestedReplyDay, {})).toEqual([
      expect.objectContaining({
        agentKind: 'claude',
        model: 'haiku',
        chanceBand: '60',
        calls: 1,
        shown: 1,
        used: 1,
        sentAsIs: 1,
        none: 0,
      }),
    ]);
  });

  it('states the part of the cost Geniro priced from the catalog', async () => {
    models = [{ id: 'gpt-6-luna', label: 'GPT-6 Luna' }];
    config.set({
      ...HAIKU,
      chosen: {
        agent: AgentKind.Codex,
        model: 'gpt-6-luna',
        effort: null,
        modelParameters: {},
        configDir: null,
      },
    });
    reply = async () =>
      readCodexExecAnswer(
        [
          '{"type":"item.completed","item":{"type":"agent_message","text":"write the tests | 62"}}',
          '{"type":"turn.completed","usage":{"input_tokens":1000,"output_tokens":100}}',
        ].join('\n'),
        'gpt-6-luna',
        {
          input: 1,
          output: 6,
          cacheRead: null,
          cacheWrite: null,
          tiers: [],
          contextTokens: null,
        },
        () => 'refused',
      );
    new UsageRecorderService(
      orm.em.fork(),
      bus,
      runs,
      nodes,
      new UsageEventDao(orm.em.fork()),
      new UsageEventBus(),
    ).onModuleInit();
    await replies.suggest('run-1');
    await vi.waitFor(async () =>
      expect(await replies.figures()).toMatchObject({
        costUsd: 0.0016,
        estimatedCostUsd: 0.0016,
      }),
    );
  });

  it('asks once about an answer that suggests nothing, and never keeps its words', async () => {
    reply = async () => answer('SECRETLY-UNSURE words | 12');
    await expect(reason()).resolves.toBe('low_chance');
    await expect(reason()).resolves.toBe('low_chance');
    expect(asked).toHaveLength(1);
    const [counted] = await orm.em.fork().find(SuggestedReplyDay, {});
    expect(counted).toMatchObject({ calls: 1, none: 1, chanceBand: '10' });
    expect(JSON.stringify(counted)).not.toContain('UNSURE');
  });

  it('tells the user after three refusals in a row, waits between them, and takes it back on the first answer', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const changes = vi.fn();
    writers.onStatusChanged(changes);
    reply = async () => ({ text: null, usage: null, failure: 'refused' });
    for (let miss = 1; miss <= 3; miss += 1) {
      await chat(`miss-${miss}`);
      await said('assistant', 'Done', { runId: `miss-${miss}` });
      expect(writers.status().state).toBe('ready');
      await expect(reason(`miss-${miss}`)).resolves.toBe('not_answering');
      await expect(reason()).resolves.toBe('not_answering');
      expect(asked).toHaveLength(miss);
      vi.setSystemTime(Date.now() + 5 * 60_000);
    }
    expect(writers.status()).toMatchObject({
      state: 'not_answering',
      needsUser: true,
      agent: 'claude',
      model: 'haiku',
      modelName: 'Haiku 5.5',
    });
    expect(changes).toHaveBeenCalledTimes(1);

    reply = async () => answer('write the tests | 62');
    await expect(replies.suggest('run-1')).resolves.toMatchObject({
      status: 'ready',
    });
    expect(writers.status()).toMatchObject({
      state: 'ready',
      needsUser: false,
    });
    expect(changes).toHaveBeenCalledTimes(2);
  });

  it('names the model that refuses as the list does when a thread ran on its full id', () => {
    models = [
      { id: 'default', label: 'Default', resolvedModel: 'claude-opus-5-6' },
      { id: 'opus', label: 'Opus 5.6', resolvedModel: 'claude-opus-5-6' },
    ];
    config.set({ enabled: true, writer: 'thread', chosen: null });
    for (let miss = 1; miss <= 3; miss += 1) {
      writers.noteAnswer(
        {
          agent: AgentKind.Claude,
          model: 'claude-opus-5-6',
          effort: null,
          modelParameters: {},
          configDir: null,
        },
        'refused',
      );
    }
    expect(writers.status()).toMatchObject({
      state: 'not_answering',
      modelName: 'Opus 5.6',
    });
  });

  it.each(['limited', 'unreachable'] as const)(
    'raises no alert over a cause that passes: %s',
    async (failure) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      reply = async () => ({ text: null, usage: null, failure });
      for (let miss = 1; miss <= 4; miss += 1) {
        await chat(`miss-${miss}`);
        await said('assistant', 'Done', { runId: `miss-${miss}` });
        await reason(`miss-${miss}`);
        vi.setSystemTime(Date.now() + 40 * 60_000);
      }
      expect(asked).toHaveLength(4);
      expect(writers.status()).toMatchObject({ state: 'ready' });
    },
  );

  it('tells the background list when the settings start or end the pause it names', async () => {
    planUse = 100;
    background.accounts.note(
      {
        account: { agentKind: AgentKind.Claude, configDir: '/p/work' },
        cause: 'limit',
        window: 'weekly',
        usedPercent: 100,
        resetsAt: RESETS,
      },
      'haiku',
    );
    let told = 0;
    background.registry.allChanges().subscribe(() => (told += 1));
    const holds = async () =>
      (await background.registry.list({ limit: 5 })).holds.length;

    config.set({ ...HAIKU, writer: 'thread' });
    expect({ told, holds: await holds() }).toEqual({ told: 1, holds: 0 });

    config.set(HAIKU);
    expect({ told, holds: await holds() }).toEqual({ told: 2, holds: 1 });
  });

  it('says which limit holds the one model of every chat, by the CLI’s own words too, and asks on the account put in its place', async () => {
    reply = async () => ({
      text: null,
      usage: null,
      failure: 'limited',
      said: "You've hit your weekly limit · resets Jan 3, 2099 at 3pm (Asia/Tbilisi)",
    });
    await reason();
    const account = { agentKind: AgentKind.Claude, configDir: '/p/work' };
    expect(writers.status().hold).toMatchObject({
      account,
      cause: 'limit',
      window: 'weekly',
      resetsAt: '2099-01-03T11:00:00.000Z',
    });
    await said('user', 'Yes');
    await said('assistant', 'Tests are green');
    await expect(reason()).resolves.toBe('near_limit');
    expect(asked).toHaveLength(1);

    reply = async () => answer('merge it | 62');
    await background.registry.run({
      jobIds: [],
      choice: {
        agentKind: AgentKind.Claude,
        model: 'sonnet',
        effort: null,
        contextWindow: null,
        modelParameters: {},
        configDir: '/p/spare',
      },
      later: { account, on: true },
    });
    await expect(reason()).resolves.toBeNull();
    expect(asked.at(-1)).toMatchObject({
      model: 'haiku',
      configDir: '/p/spare',
    });
    expect(writers.status()).toMatchObject({
      hold: null,
      standIn: { choice: { configDir: '/p/spare' } },
    });

    signIns.lapsedOn(AgentKind.Claude, '/p/spare');
    expect(writers.status()).toMatchObject({
      state: 'signed_out',
      standIn: { choice: { configDir: '/p/spare' } },
    });
    await expect(background.registry.list({ limit: 5 })).resolves.toMatchObject(
      {
        holds: [
          {
            hold: { account: { configDir: '/p/spare' }, cause: 'signed_out' },
            suggestedReplies: true,
            standsIn: true,
          },
        ],
      },
    );
  });

  it.each(['thread', 'light'] as const)(
    'never sends a chat to the account put in place of its own: %s',
    async (writer) => {
      config.set({ enabled: true, writer, chosen: null });
      await background.standIns.set({
        account: { agentKind: AgentKind.Claude, configDir: '/p/own' },
        choice: {
          agentKind: AgentKind.Claude,
          model: null,
          effort: null,
          contextWindow: null,
          modelParameters: {},
          configDir: '/p/spare',
        },
        until: RESETS,
      });
      await replies.suggest('run-1');
      expect(asked).toEqual([expect.objectContaining({ configDir: '/p/own' })]);
    },
  );

  it('asks no more than the day allows', async () => {
    const day = (await import('../../stats/utils/usage-fold')).localDateKey(
      new Date(),
    );
    const key = { day, agentKind: AgentKind.Codex, model: 'm', chanceBand: '' };
    await days.add(key, ['calls']);
    await orm.em
      .fork()
      .nativeUpdate(SuggestedReplyDay, { day }, { calls: ASKS_PER_DAY });
    await expect(reason()).resolves.toBe('capped');
    expect(asked).toEqual([]);
  });

  it('asks about every fourth answer once twenty shown went unused, after a restart too, until one is used', async () => {
    const show = async (n: number) => {
      const runId = `thread-${n}`;
      await chat(runId);
      await said('assistant', 'Done', { runId });
      const suggested = await replies.suggest(runId);
      if (suggested.id !== null) {
        await replies.report(runId, suggested.id, 'shown');
      }
      return { runId, ...suggested };
    };
    for (let n = 1; n <= UNUSED_BEFORE_REST; n += 1) {
      await expect(show(n)).resolves.toMatchObject({ status: 'ready' });
    }
    build();
    config.set(HAIKU);
    const resting = [];
    for (let n = 101; n < 101 + RESTING_EVERY; n += 1) {
      resting.push(await show(n));
    }
    expect(resting.map(({ reason: why }) => why)).toEqual([
      'resting',
      'resting',
      'resting',
      null,
    ]);
    expect(asked).toHaveLength(UNUSED_BEFORE_REST + 1);
    await expect(replies.figures()).resolves.toMatchObject({ resting: true });
    const shown = resting.at(-1)!;
    await replies.report(shown.runId, shown.id!, 'used');
    await expect(show(200)).resolves.toMatchObject({ status: 'ready' });
    await expect(show(201)).resolves.toMatchObject({ status: 'ready' });
  });

  describe('how the chosen writer runs', () => {
    it('asks with the effort, parameters and account chosen, and gives that answer longer', async () => {
      config.set(
        tuned({ effort: 'high', modelParameters: { fastMode: 'on' } }),
      );
      await replies.suggest('run-1');
      expect(asked[0]).toMatchObject({
        effort: 'high',
        modelParameters: { fastMode: 'on' },
        configDir: '/p/work',
        timeoutMs: 60_000,
      });
    });

    it('leaves an ask with no effort chosen its ordinary time', async () => {
      config.set(tuned({ modelParameters: { fastMode: 'on' } }));
      await replies.suggest('run-1');
      expect(asked[0]).toMatchObject({ effort: null });
      expect(asked[0]!.timeoutMs).toBeUndefined();
    });

    it('runs on the default an effort the CLI does not accept', async () => {
      config.set(tuned({ effort: 'nonsense' }));
      await replies.suggest('run-1');
      expect(asked[0]).toMatchObject({ effort: null });
      expect(asked[0]!.timeoutMs).toBeUndefined();
    });

    it('asks again once the effort or a parameter changes, however they are ordered', async () => {
      config.set(tuned({ modelParameters: { one: 'a', two: 'b' } }));
      await replies.suggest('run-1');
      config.set(tuned({ modelParameters: { two: 'b', one: 'a' } }));
      await replies.suggest('run-1');
      expect(asked).toHaveLength(1);

      config.set(tuned({ modelParameters: { one: 'c', two: 'b' } }));
      await replies.suggest('run-1');
      expect(asked).toHaveLength(2);

      config.set(
        tuned({ effort: 'high', modelParameters: { one: 'c', two: 'b' } }),
      );
      await replies.suggest('run-1');
      expect(asked).toHaveLength(3);
    });

    it.each([
      ['a guess under the chance', 'write the tests | 10', 'low_chance'],
      ['a refusal', null, 'not_answering'],
    ] as const)(
      'asks about the same answer again after %s, once a setting changes',
      async (_, text, why) => {
        reply = async () =>
          text === null
            ? { text, usage: null, failure: 'refused' }
            : answer(text);
        await expect(reason()).resolves.toBe(why);
        await expect(reason()).resolves.toBe(why);
        expect(asked).toHaveLength(1);

        reply = async () => answer('write the tests | 62');
        config.set(tuned({ effort: 'high' }));
        await expect(replies.suggest('run-1')).resolves.toMatchObject({
          status: 'ready',
          text: 'write the tests',
        });
        expect(asked).toHaveLength(2);
      },
    );

    it('tells clients when what an ask runs with changes while the status stays the same', () => {
      const changes = vi.fn();
      writers.onStatusChanged(changes);
      config.set(tuned({}));
      expect(changes).not.toHaveBeenCalled();

      config.set(tuned({ effort: 'high' }));
      config.set(
        tuned({ effort: 'high', modelParameters: { fastMode: 'false' } }),
      );
      expect(changes).toHaveBeenCalledTimes(2);
      expect(writers.status().state).toBe('ready');
    });

    it('gives up a turn it cannot get in time to answer a client, and asks at a later visit', async () => {
      config.set(tuned({ effort: 'high' }));
      for (const runId of ['run-2', 'run-3']) {
        await chat(runId);
        await said('assistant', 'Done', { runId });
      }
      const release: (() => void)[] = [];
      reply = () =>
        new Promise((resolve) => {
          release.push(() => resolve(answer('write the tests | 62')));
        });
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const first = replies.suggest('run-1');
      const second = replies.suggest('run-2');
      await vi.waitFor(() => expect(asked).toHaveLength(2));

      let third: string | null | undefined;
      void reason('run-3').then((why) => {
        third = why;
      });
      await vi.waitFor(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
        expect(third).toBe('busy');
      });
      expect(asked).toHaveLength(2);

      release.forEach((done) => done());
      await Promise.all([first, second]);
      reply = async () => answer('write the tests | 62');
      await expect(replies.suggest('run-3')).resolves.toMatchObject({
        status: 'ready',
      });
      expect(asked).toHaveLength(3);
    });

    it.each(['thread', 'light'] as const)(
      'asks the %s writer with no effort or parameters, in the ordinary time',
      async (writer) => {
        config.set({
          ...tuned({ effort: 'high', modelParameters: { fastMode: 'on' } }),
          writer,
        });
        await replies.suggest('run-1');
        expect(asked[0]).toMatchObject({ effort: null, modelParameters: {} });
        expect(asked[0]!.timeoutMs).toBeUndefined();
      },
    );
  });

  describe('who writes', () => {
    it.each([
      ['light', { agent: 'claude', model: 'haiku', configDir: '/p/own' }],
      ['thread', { agent: 'claude', model: 'opus', configDir: '/p/own' }],
    ] as const)(
      "asks the thread's own agent and account under %s",
      async (writer, expected) => {
        config.set({ enabled: true, writer, chosen: null });
        await replies.suggest('run-1');
        expect(asked).toEqual([expect.objectContaining(expected)]);
      },
    );

    it('takes the model the CLI last reported when the thread names none, and the account its folder pins', async () => {
      await change({ model: null });
      await row('turn_complete', {
        usage: { contextModel: 'claude-opus-5-6' },
      });
      pin = 'pinned';
      config.set({ enabled: true, writer: 'thread', chosen: null });
      await replies.suggest('run-1');
      expect(asked).toEqual([
        expect.objectContaining({
          model: 'claude-opus-5-6',
          configDir: '/work/pinned',
        }),
      ]);
    });

    it('answers a Cursor thread only from one model chosen for every thread', async () => {
      await change({ agentKind: AgentKind.CursorAgent, model: 'auto' });
      for (const writer of ['light', 'thread'] as const) {
        config.set({ enabled: true, writer, chosen: null });
        await expect(reason()).resolves.toBe('unsupported_agent');
      }
      expect(asked).toEqual([]);
      config.set(HAIKU);
      await expect(replies.suggest('run-1')).resolves.toMatchObject({
        status: 'ready',
      });
    });

    it('keeps a local model local', async () => {
      await change({ model: 'ollama/qwen' });
      config.set({ enabled: true, writer: 'light', chosen: null });
      await replies.suggest('run-1');
      expect(asked).toEqual([
        expect.objectContaining({ model: 'ollama/qwen' }),
      ]);
    });

    describe('in a team', () => {
      const lead = member('lead', {
        agent: AgentKind.Claude,
        model: 'opus',
        configDir: '/p/one',
        pool: [
          { agent: AgentKind.Codex, model: 'gpt-6-sol', configDir: '/p/two' },
        ],
      });

      beforeEach(async () => {
        await change({
          status: 'running',
          teamId: 'crew',
          agentKind: null,
          model: null,
          configDir: null,
          teamSnapshot: teamSnapshotOf(teamOf([lead, member('dev')])),
        });
        config.set({ enabled: true, writer: 'light', chosen: null });
        await said('assistant', 'Dev is on it', { memberId: 'lead' });
      });

      const stamp = (agentKind: AgentKind, model: string) =>
        orm.em.fork().insert(
          NodeState,
          Object.assign(new NodeState(), {
            runId: 'run-1',
            memberId: 'lead',
            status: 'completed',
            agentKind,
            model,
          }),
        );

      it('asks under the account of the pool member that wrote the reply, while its callees work', async () => {
        await row(
          'system',
          { nodePoolHandOff: true, member: 2, fromMember: 1 },
          { memberId: 'lead' },
        );
        await stamp(AgentKind.Codex, 'gpt-6-sol');
        await expect(replies.suggest('run-1')).resolves.toMatchObject({
          status: 'ready',
        });
        expect(asked).toEqual([
          expect.objectContaining({
            agent: 'codex',
            model: 'gpt-6-luna',
            configDir: '/p/two',
          }),
        ]);
      });

      it('asks nobody when it cannot tell which account wrote the reply', async () => {
        await stamp(AgentKind.Codex, 'gpt-5');
        await expect(reason()).resolves.toBe('unsupported_agent');
        expect(asked).toEqual([]);
      });

      it.each([
        ['the lead works', { rootsWorking: 1, held: false }],
        ['the lead waits for its sub-agents', { rootsWorking: 0, held: true }],
      ])('asks nobody while %s', async (_what, live) => {
        await stamp(AgentKind.Claude, 'opus');
        team = live;
        await expect(reason()).resolves.toBe('working');
        expect(asked).toEqual([]);
      });
    });
  });
});
