import { randomUUID } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { BadRequestException, ConflictException } from '@packages/common';
import { afterEach, beforeEach, expect, vi } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
import {
  type LibraryEntry,
  lookUp,
} from '../../agent-library/utils/library-scope';
import { fakeKeychain } from '../../agents/__tests__/fake-keychain';
import { profileOwning } from '../../agents/__tests__/fake-profile-identity';
import { ItemDao } from '../../agents/dao/item.dao';
import { RunDao } from '../../agents/dao/run.dao';
import { AgentEventBus } from '../../agents/services/agent-events.bus';
import {
  ApprovalRegistry,
  type PendingApproval,
} from '../../agents/services/approval-registry';
import type { ChatService } from '../../agents/services/chat.service';
import { OutsideReplyBroker } from '../../agents/services/outside-reply.broker';
import { ProcessRegistry } from '../../agents/services/process-registry';
import { ThreadAnswerService } from '../../agents/services/thread-answer.service';
import { clearSecrets } from '../../diagnostics/utils/redact';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import type { TaskRunsService } from '../../tasks/services/task-runs.service';
import type { ProjectRunStart } from '../../tasks/tasks.types';
import type { AnswerImagesService } from '../../teams/services/answer-images.service';
import type { TeamExecutorService } from '../../teams/services/team-executor.service';
import type { TeamOverlayService } from '../../teams/services/team-overlay.service';
import type { TeamStoreService } from '../../teams/services/team-store.service';
import { MessageTriggerDao } from '../../triggers/dao/message-trigger.dao';
import { TriggerOwnerDao } from '../../triggers/dao/trigger-owner.dao';
import { TriggerThreadDao } from '../../triggers/dao/trigger-thread.dao';
import { MessageTrigger } from '../../triggers/entity/message-trigger.entity';
import { TriggerCard } from '../../triggers/entity/trigger-card.entity';
import { TriggerMessage } from '../../triggers/entity/trigger-message.entity';
import { TriggerOwner } from '../../triggers/entity/trigger-owner.entity';
import { TriggerThread } from '../../triggers/entity/trigger-thread.entity';
import { TriggerChatsService } from '../../triggers/services/trigger-chats.service';
import { TriggerEventBus } from '../../triggers/services/trigger-events.bus';
import { TriggerGate } from '../../triggers/services/trigger-gate';
import { TriggerPorts } from '../../triggers/services/trigger-ports.registry';
import { TriggerPresenceService } from '../../triggers/services/trigger-presence.service';
import { TriggerRepliesService } from '../../triggers/services/trigger-replies.service';
import { TriggerSendersService } from '../../triggers/services/trigger-senders.service';
import { TriggersService } from '../../triggers/services/triggers.service';
import { DIRECT_PLACE } from '../../triggers/triggers.types';
import { SlackCompanyDao } from '../dao/slack-company.dao';
import { SlackConnectionDao } from '../dao/slack-connection.dao';
import { SlackCompany } from '../entity/slack-company.entity';
import { SlackCompanyBot } from '../entity/slack-company-bot.entity';
import { SlackConnection } from '../entity/slack-connection.entity';
import { SlackApiClient } from '../services/slack-api.client';
import { SlackCliService } from '../services/slack-cli.service';
import { SlackCompanyService } from '../services/slack-company.service';
import { SlackConnectionService } from '../services/slack-connection.service';
import { SlackSecretsService } from '../services/slack-secrets.service';
import { SlackSetupService } from '../services/slack-setup.service';
import { SlackStatusService } from '../services/slack-status.service';
import {
  APP_TOKEN,
  BOT_TOKEN,
  FakeSlack,
  OTHER_APP_TOKEN,
  OTHER_BOT_TOKEN,
  type PostedMessage,
} from './fake-slack';

export const OWNER = 'UOWNER';
export const STRANGER = 'USTRANGER';
export const TOKENS = { appToken: APP_TOKEN, botToken: BOT_TOKEN };
/** Those of another app in the same workspace. */
export const OTHER_TOKENS = {
  appToken: OTHER_APP_TOKEN,
  botToken: OTHER_BOT_TOKEN,
};
export const TEAM = 'crew';
export const START = { branch: 'geniro/slack-x' };
export const PROFILE = randomUUID();
export const HOUR_MS = 60 * 60_000;
export const DAEMON_PORT = 47_641;

export let orm: MikroORM;
export let slack: FakeSlack;
export let keychain: ReturnType<typeof fakeKeychain>;
export let baseUrl: string;
/** The stand-in for Slack's command-line tool. */
export let tool: ReturnType<typeof slackTool>;
export let project: Project;
/** The teams there are. */
export let library: LibraryEntry[];
/** Why no team can be put together; null while they all can. */
let brokenTeam: string | null = null;
let daemons: { close: () => void }[];

export function breakTeam(why: string): void {
  brokenTeam = why;
}

export function aTeam(over: Partial<LibraryEntry> = {}): LibraryEntry {
  return {
    id: TEAM,
    name: 'Crew',
    projectId: null,
    basedOn: null,
    insteadOf: null,
    ...over,
  };
}

function slackTool() {
  const beside = mkdtempSync(join(tmpdir(), 'geniro-slack-tool-'));
  const program = join(beside, 'slack');
  copyFileSync(join(__dirname, 'fake-slack-cli.sh'), program);
  chmodSync(program, 0o700);
  const lines = (name: string): string[] =>
    existsSync(join(beside, name))
      ? readFileSync(join(beside, name), 'utf8').trim().split('\n')
      : [];
  return {
    program,
    beside,
    /** Where the tool lives while a setup runs. */
    folder: join(beside, 'geniro', 'slack-cli'),
    /** How the next calls go: `limit`, `approval`, `refused`, `unrevoked`, `offline`, `org`; ordinary without one. */
    goes: (mode: string) => writeFileSync(join(beside, 'mode'), mode),
    /** The commands it was given, without where its folder is. */
    calls: () =>
      lines('calls').map((call) => call.replace(/ --config-dir .*$/, '')),
    env: () => lines('env'),
    signedOut: () => existsSync(join(beside, 'signed-out')),
  };
}

/** The Slack and triggers modules over a real database and a stand-in for Slack; the chats are doubles. */
export function daemon(profileId = PROFILE) {
  const em = orm.em;
  const runs = new RunDao(em);
  const items = new ItemDao(em);
  const bus = new AgentEventBus();
  const approvals = new ApprovalRegistry();
  const events = new TriggerEventBus();
  const threads = new TriggerThreadDao(em);
  const triggerDao = new MessageTriggerDao(em);
  const projects = new ProjectDao(em);
  const ports = new TriggerPorts();
  const gate = new TriggerGate();
  const owners = new TriggerOwnerDao(em);
  const senders = new TriggerSendersService(owners, events);
  const triggers = new TriggersService(
    em,
    triggerDao,
    projects,
    new ProjectEventBus(),
    events,
    {
      files: async () => ({}),
      entriesOf: () => library,
    } as unknown as TeamStoreService,
    {
      effectiveBySlug: async (slug: string, projectId: string) => {
        if (lookUp(library, slug, projectId, null).kind !== 'found') {
          throw new BadRequestException('TEAM_NOT_HERE', slug);
        }
      },
      refusalOf: async (slug: string, projectId: string) => {
        if (brokenTeam !== null) {
          return { reason: brokenTeam, detail: 'crew.team.yaml' };
        }
        const { kind } = lookUp(library, slug, projectId, null);
        return kind === 'several'
          ? { reason: 'TEAM_SEVERAL_HERE' }
          : kind === 'found'
            ? null
            : { reason: 'TEAM_NOT_HERE' };
      },
      teamHere: async (slug: string, projectId: string) => {
        const found = lookUp(library, slug, projectId, null);
        return { slug: found.kind === 'found' ? found.id : slug };
      },
    } as unknown as TeamOverlayService,
  );
  const replies = new TriggerRepliesService(
    em,
    threads,
    ports,
    approvals,
    new ThreadAnswerService(em, items),
    runs,
    items,
    triggers,
    gate,
    senders,
  );
  const presence = new TriggerPresenceService(
    em,
    threads,
    ports,
    runs,
    items,
    approvals,
    replies,
  );

  const outsideReplies = new OutsideReplyBroker();
  const startProjectRun = vi.fn(async (input: ProjectRunStart) => {
    const run = await seedRun({ id: input.runId });
    await row(
      run.id,
      'message',
      { text: input.storedPrompt ?? input.prompt },
      'user',
    );
    return { runId: run.id };
  });
  const take = async (
    runId: string,
    text: string,
    clientMessageId: string | undefined,
  ): Promise<void> => {
    const joins = (await runs.getById(runId, em.fork()))?.status === 'running';
    await orm.em.fork().nativeUpdate(Run, { id: runId }, { status: 'running' });
    await row(
      runId,
      'message',
      {
        text,
        clientMessageId,
        ...(joins ? { deliveryId: `d-${clientMessageId}` } : {}),
      },
      'user',
    );
  };
  /** What reached the team. */
  const sendMessage = vi.fn(
    async (
      runId: string,
      text: string,
      extras: {
        clientMessageId?: string;
        ownTurn?: boolean;
        /** What the agent is given for it. */
        prompt?: string;
      } = {},
    ) => {
      const kept = await items.userMessageByClientId(
        runId,
        extras.clientMessageId ?? '',
      );
      if (kept !== null) {
        return;
      }
      const run = await runs.getById(runId, em.fork());
      if (extras.ownTurn === true && run?.status === 'running') {
        throw new ConflictException('RUN_BUSY', 'busy');
      }
      await take(runId, text, extras.clientMessageId);
    },
  );
  const cancel = vi.fn(async (runId: string) => {
    await row(runId, 'turn_cancelled', {});
    await em.fork().nativeUpdate(Run, { id: runId }, { status: 'cancelled' });
    bus.publishRunStatus({ runId, status: 'cancelled' } as never);
    return { cancelled: true };
  });
  const resolveWith = (
    runId: string,
    requestId: string,
    allow: boolean,
    text?: string,
  ): void => {
    if (
      !approvals.resolve(runId, requestId, allow, text, undefined, 'remote')
    ) {
      throw new ConflictException('QUESTION_CLOSED', 'no longer waiting');
    }
  };
  const chats = new TriggerChatsService(
    em,
    threads,
    triggers,
    senders,
    ports,
    gate,
    replies,
    presence,
    projects,
    runs,
    items,
    { startProjectRun } as unknown as TaskRunsService,
    { noteInfo: async () => undefined } as unknown as ChatService,
    {
      cancel,
      sendMessage: (runId: string, prompt: string, ...rest: unknown[]) =>
        sendMessage(runId, rest[3] as string, {
          prompt,
          clientMessageId: rest[1] as string,
          ownTurn: rest[9] as boolean | undefined,
        }),
    } as unknown as TeamExecutorService,
    {
      answer: (runId: string, requestId: string, { text }: { text: string }) =>
        resolveWith(runId, requestId, true, text),
      verdict: (
        runId: string,
        requestId: string,
        { allow }: { allow: boolean },
      ) => resolveWith(runId, requestId, allow),
    } as unknown as AnswerImagesService,
    approvals,
    bus,
    outsideReplies,
  );
  const connections = new SlackConnectionDao(em);
  const secrets = new SlackSecretsService(keychain.run);
  const api = new SlackApiClient(baseUrl);
  const cli = new SlackCliService(
    { program: tool.program },
    tool.folder,
    new ProcessRegistry(),
  );
  const connection = new SlackConnectionService(
    connections,
    new SlackCompanyDao(em),
    secrets,
    api,
    cli,
    profileOwning(profileId),
    senders,
    chats,
    ports,
    events,
  );
  const setup = new SlackSetupService(cli, connection, events);
  const company = new SlackCompanyService(
    new SlackCompanyDao(em),
    secrets,
    api,
    connection,
    setup,
    profileOwning(profileId),
    events,
    { token: 't', version: '1', startedAt: 0, port: DAEMON_PORT },
  );
  chats.onModuleInit();
  chats.onApplicationBootstrap();
  const built = {
    company,
    status: new SlackStatusService(connection, setup, company),
    bus,
    approvals,
    triggers,
    chats,
    connection,
    cli,
    setup,
    senders,
    owners,
    startProjectRun,
    sendMessage,
    cancel,
    ports,
    threads,
    runs,
    replies,
    outsideReplies,
    connections,
    secrets,
    api,
    close: () => {
      company.onModuleDestroy();
      setup.onModuleDestroy();
      connection.onModuleDestroy();
      chats.onModuleDestroy();
      presence.onModuleDestroy();
    },
  };
  daemons.push(built);
  return built;
}

export async function seedRun(over: Partial<Run> = {}): Promise<Run> {
  const em = orm.em.fork();
  const run = Object.assign(new Run(), {
    id: randomUUID(),
    status: 'running',
    title: 'x',
    teamId: TEAM,
    cwd: project.folder,
    ...over,
  } as Run);
  em.persist(run);
  await em.flush();
  return run;
}

/** The next row of a chat. */
export async function row(
  runId: string,
  kind: Item['kind'],
  payload: unknown,
  role: Item['role'] = null,
): Promise<void> {
  const em = orm.em.fork();
  em.persist(
    Object.assign(new Item(), {
      id: randomUUID(),
      runId,
      seq: await em.count(Item, { runId }),
      kind,
      role,
      memberId: null,
      payload: JSON.stringify(payload),
    } as Item),
  );
  await em.flush();
}

export type Daemon = ReturnType<typeof daemon>;

export async function connected(built: Daemon): Promise<void> {
  await vi.waitFor(async () => {
    expect((await built.connection.status()).state).toBe('connected');
  });
}

/** Connected, claimed by the owner and starting work from direct messages. */
export async function ready(): Promise<Daemon> {
  const built = daemon();
  const { code } = await built.connection.connect(TOKENS);
  await connected(built);
  slack.write(OWNER, code!.value);
  await said('This is your Geniro now');
  await built.triggers.create({
    source: 'slack',
    projectId: project.id,
    place: DIRECT_PLACE,
    placeName: 'Direct messages',
    teamSlug: TEAM,
  });
  return built;
}

/** A chat the owner opened from a direct message. */
export async function chatFromSlack(built: Daemon) {
  const { ts } = slack.write(OWNER, 'fix the login');
  const start = await dueStart(built);
  const { runId } = await built.chats.start(start.startId, START);
  await vi.waitFor(() => {
    expect(slack.statuses.get(ts)?.at(-1)).toBe('processing');
  });
  return { runId, ts, startId: start.startId };
}

export async function dueStart(built: Daemon) {
  return vi.waitFor(async () => {
    const [start] = await built.chats.due();
    expect(start).toBeDefined();
    return start!;
  });
}

export function said(words: string): Promise<PostedMessage> {
  return vi.waitFor(() => {
    const message = slack.messages.find(({ shown }) => shown.includes(words));
    if (message === undefined) {
      throw new Error(
        `nobody said "${words}", only: ${slack.messages.map(({ shown }) => shown).join(' | ')}`,
      );
    }
    return message;
  });
}

/** Wait until every message written so far was dealt with. */
export async function heardOut(): Promise<void> {
  await vi.waitFor(() => {
    expect([...slack.unacknowledged]).toEqual([]);
  });
}

export function ask(
  built: Daemon,
  runId: string,
  over: Partial<PendingApproval> = {},
) {
  const respond = vi.fn((_allow: boolean, _answer?: string) => true);
  const requestId = randomUUID();
  built.approvals.track({
    runId,
    memberId: 'agent',
    requestId,
    toolName: 'Bash',
    input: { command: 'pnpm test' },
    question: false,
    origin: 'cli_command',
    agentCall: true,
    respond,
    ...over,
  });
  return { requestId, respond };
}

export function announce(built: Daemon, runId: string): void {
  built.bus.publishRunStatus({
    runId,
    status: 'running',
    awaiting: 'approval',
  } as never);
}

/** What the agent says, and the end of its turn. */
export async function answer(
  built: Daemon,
  runId: string,
  text: string,
): Promise<void> {
  await turn(runId, text);
  await finish(built, runId);
}

/** The rows of one turn's words and end, with the one a team closes its pass by. */
export async function turn(runId: string, text: string): Promise<void> {
  await row(runId, 'message', { text }, 'assistant');
  await row(runId, 'turn_complete', {});
  await row(runId, 'turn_complete', { stopReason: 'team_completed' });
}

/** Make every message look written that long ago. */
export async function age(ms: number): Promise<void> {
  await orm.em
    .fork()
    .nativeUpdate(TriggerMessage, {}, { sentAt: new Date(Date.now() - ms) });
}

export const shownIn = (threadTs: string): string[] =>
  slack.messages
    .filter((message) => message.threadTs === threadTs)
    .map(({ shown }) => shown);

export async function finish(built: Daemon, runId: string): Promise<void> {
  const em = orm.em.fork();
  await em.nativeUpdate(Run, { id: runId }, { status: 'completed' });
  built.bus.publishRunStatus({ runId, status: 'completed' } as never);
}

export const states = async (): Promise<string[]> =>
  (await orm.em.fork().find(TriggerMessage, {})).map(({ state }) => state);

/** Everything above, anew for each test of the file that calls it. */
export function freshWorld(): void {
  beforeEach(async () => {
    daemons = [];
    library = [aTeam()];
    brokenTeam = null;
    keychain = fakeKeychain();
    tool = slackTool();
    mkdirSync(join(tool.beside, 'geniro'));
    slack = new FakeSlack();
    baseUrl = await slack.start();
    orm = await MikroORM.init(
      defineConfig({
        ...GENIRO_ORM_RUNTIME,
        dbName: ':memory:',
        entities: [
          Project,
          Run,
          Item,
          MessageTrigger,
          TriggerOwner,
          TriggerThread,
          TriggerMessage,
          TriggerCard,
          SlackConnection,
          SlackCompany,
          SlackCompanyBot,
        ],
        ignoreUndefinedInQuery: true,
        allowGlobalContext: true,
        namingStrategy: UnderscoreNamingStrategy,
        discovery: { checkDuplicateFieldNames: false },
      }),
    );
    await orm.schema.create();
    project = await new ProjectDao(orm.em).create({
      name: 'Shop',
      folder: mkdtempSync(join(tmpdir(), 'geniro-shop-')),
      agentId: 'builder',
    });
  });

  afterEach(async () => {
    for (const built of daemons) {
      built.close();
    }
    await slack.stop();
    await orm.close(true);
    rmSync(project.folder, { recursive: true, force: true });
    rmSync(tool.beside, { recursive: true, force: true });
    clearSecrets();
  });
}

export const messagesOf = (runId: string) =>
  orm.em.fork().find(Item, { runId, kind: 'message', role: 'user' });

/** A start Geniro was stopped in the middle of. */
export const never = new Promise<never>(() => {});

/** Something the user writes to the chat in Geniro, and the turn it begins. */
export async function writeInGeniro(
  runId: string,
  text: string,
): Promise<void> {
  await row(runId, 'message', { text, clientMessageId: 'web-1' }, 'user');
  await orm.em.fork().nativeUpdate(Run, { id: runId }, { status: 'running' });
}

/** What stands in the chat once a question of its was answered, wherever that was. */
export function verdict(
  runId: string,
  requestId: string,
  answered: string,
): Promise<void> {
  return row(runId, 'approval_verdict', {
    id: requestId,
    allow: true,
    answer: answered,
  });
}

/** The user answers an open card in Geniro. */
export async function answerInGeniro(
  built: Daemon,
  runId: string,
  requestId: string,
  answered: string,
): Promise<void> {
  built.approvals.resolve(runId, requestId, true, answered);
  await verdict(runId, requestId, answered);
  announce(built, runId);
}

/** A question of the agent's with its options, shown in the thread. */
export async function question(
  built: Daemon,
  runId: string,
  questions: object[] = [
    {
      question: 'Which database?',
      options: [{ label: 'Postgres' }, { label: 'SQLite' }],
    },
  ],
) {
  const asked = ask(built, runId, {
    question: true,
    origin: 'question',
    agentCall: undefined,
  });
  await row(runId, 'approval_request', { id: asked.requestId, questions });
  announce(built, runId);
  return asked;
}

/** Hold the next call of a method up until `release`: before it does anything, or with its answer in hand. */
export function held(
  owner: object,
  method: string,
  answered = false,
): { reached: () => Promise<void>; release: () => void } {
  const methods = owner as Record<
    string,
    (...args: unknown[]) => Promise<unknown>
  >;
  const original = methods[method]!.bind(owner);
  let release!: () => void;
  const open = new Promise<void>((resolve) => {
    release = resolve;
  });
  const spy = vi
    .spyOn(methods, method)
    .mockImplementationOnce(async (...args) => {
      const answer = answered ? await original(...args) : null;
      await open;
      return answered ? answer : original(...args);
    });
  return {
    release,
    reached: () =>
      vi.waitFor(() => {
        expect(spy).toHaveBeenCalled();
      }),
  };
}

/** Geniro dies right after this call did its work: nobody ever hears of it. */
export function diesAfter(
  owner: object,
  method: string,
): { reached: () => Promise<void> } {
  const methods = owner as Record<
    string,
    (...args: unknown[]) => Promise<unknown>
  >;
  const original = methods[method]!.bind(owner);
  let done = false;
  vi.spyOn(methods, method).mockImplementation(async (...args) => {
    await original(...args);
    done = true;
    return never;
  });
  return {
    reached: () =>
      vi.waitFor(() => {
        expect(done).toBe(true);
      }),
  };
}

/** Another Geniro over the same database, connected by itself. */
export async function restarted(built: Daemon): Promise<Daemon> {
  built.close();
  const again = daemon();
  again.connection.onApplicationBootstrap();
  await connected(again);
  return again;
}

/** Let everything already under way go as far as it can. */
export async function quiet(): Promise<void> {
  for (let turns = 0; turns < 60; turns += 1) {
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  }
}
