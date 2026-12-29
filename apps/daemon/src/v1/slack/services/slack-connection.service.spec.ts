import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
  defineConfig,
  MikroORM,
  UnderscoreNamingStrategy,
} from '@mikro-orm/sqlite';
import { ConflictException } from '@packages/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { GENIRO_ORM_RUNTIME } from '../../../db/sqlite.driver';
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
import { ThreadAnswerService } from '../../agents/services/thread-answer.service';
import { clearSecrets, redactSecrets } from '../../diagnostics/utils/redact';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { ProjectEventBus } from '../../projects/services/project-events.bus';
import { Item } from '../../runs/entity/item.entity';
import { Run } from '../../runs/entity/run.entity';
import type { TaskRunsService } from '../../tasks/services/task-runs.service';
import type { ProjectRunStart } from '../../tasks/tasks.types';
import type { AnswerImagesService } from '../../teams/services/answer-images.service';
import type { TeamExecutorService } from '../../teams/services/team-executor.service';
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
import { TriggerPorts } from '../../triggers/services/trigger-ports.registry';
import { TriggerRepliesService } from '../../triggers/services/trigger-replies.service';
import { TriggerSendersService } from '../../triggers/services/trigger-senders.service';
import { TriggersService } from '../../triggers/services/triggers.service';
import { DIRECT_PLACE } from '../../triggers/triggers.types';
import {
  APP_TOKEN,
  BOT_TOKEN,
  FakeSlack,
  type PostedMessage,
} from '../__tests__/fake-slack';
import { SlackConnectionDao } from '../dao/slack-connection.dao';
import { SaveSlackTokensDto } from '../dto/slack.dto';
import { SlackConnection } from '../entity/slack-connection.entity';
import { SlackPort } from './slack.port';
import { SlackApiClient } from './slack-api.client';
import { SlackConnectionService } from './slack-connection.service';
import { SlackSecretsService } from './slack-secrets.service';

const OWNER = 'UOWNER';
const STRANGER = 'USTRANGER';
const TOKENS = { appToken: APP_TOKEN, botToken: BOT_TOKEN };
const START = { branch: 'geniro/slack-x' };
const PROFILE = randomUUID();
const HOUR_MS = 60 * 60_000;

let orm: MikroORM;
let slack: FakeSlack;
let keychain: ReturnType<typeof fakeKeychain>;
let baseUrl: string;
let project: Project;
let daemons: { close: () => void }[];

/** The Slack and triggers modules over a real database and a stand-in for Slack; the chats are doubles. */
function daemon(profileId = PROFILE) {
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
  const owners = new TriggerOwnerDao(em);
  const senders = new TriggerSendersService(owners, events);
  const triggers = new TriggersService(
    em,
    triggerDao,
    projects,
    new ProjectEventBus(),
    events,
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
  );

  const startProjectRun = vi.fn(async (input: ProjectRunStart) => {
    const { teamSlug = null } = input.target;
    const run = await seedRun({
      id: input.runId,
      teamId: teamSlug ?? null,
    });
    await row(
      run.id,
      'message',
      {
        text: input.prompt,
        ...(run.teamId === null
          ? { clientMessageId: input.clientMessageId }
          : {}),
      },
      'user',
    );
    return { runId: run.id };
  });
  const take = async (
    runId: string,
    text: string,
    clientMessageId: string | undefined,
  ): Promise<void> => {
    await orm.em.fork().nativeUpdate(Run, { id: runId }, { status: 'running' });
    await row(runId, 'message', { text, clientMessageId }, 'user');
  };
  const sendMessage = vi.fn(
    async (
      runId: string,
      text: string,
      _images?: unknown,
      extras: { clientMessageId?: string; ownTurn?: boolean } = {},
    ) => {
      const run = await runs.getById(runId, em.fork());
      if (extras.ownTurn === true && run?.status === 'running') {
        throw new ConflictException('RUN_BUSY', 'busy');
      }
      await take(runId, text, extras.clientMessageId);
    },
  );
  const sendToTeam = vi.fn(
    (runId: string, text: string, _images?: unknown, id?: string) =>
      take(runId, text, id),
  );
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
    replies,
    projects,
    runs,
    items,
    { startProjectRun } as unknown as TaskRunsService,
    {
      sendMessage,
      noteInfo: async () => undefined,
    } as unknown as ChatService,
    { sendMessage: sendToTeam } as unknown as TeamExecutorService,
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
  );
  const connection = new SlackConnectionService(
    new SlackConnectionDao(em),
    new SlackSecretsService(keychain.run),
    new SlackApiClient(baseUrl),
    profileOwning(profileId),
    senders,
    chats,
    ports,
    events,
  );
  chats.onModuleInit();
  chats.onApplicationBootstrap();
  const built = {
    bus,
    approvals,
    triggers,
    chats,
    connection,
    senders,
    owners,
    startProjectRun,
    sendMessage,
    sendToTeam,
    close: () => {
      connection.onModuleDestroy();
      chats.onModuleDestroy();
    },
  };
  daemons.push(built);
  return built;
}

async function seedRun(over: Partial<Run> = {}): Promise<Run> {
  const em = orm.em.fork();
  const run = Object.assign(new Run(), {
    id: randomUUID(),
    status: 'running',
    title: 'x',
    agentKind: 'claude',
    cwd: project.folder,
    ...over,
  } as Run);
  em.persist(run);
  await em.flush();
  return run;
}

/** The next row of a chat. */
async function row(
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

type Daemon = ReturnType<typeof daemon>;

async function connected(built: Daemon): Promise<void> {
  await vi.waitFor(async () => {
    expect((await built.connection.status()).state).toBe('connected');
  });
}

/** Connected, claimed by the owner and starting work from direct messages. */
async function ready(): Promise<Daemon> {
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
  });
  return built;
}

/** A chat the owner opened from a direct message. */
async function chatFromSlack(built: Daemon) {
  const { ts } = slack.write(OWNER, 'fix the login');
  const start = await dueStart(built);
  const { runId } = await built.chats.start(start.startId, START);
  await said('Working on it in Shop');
  return { runId, ts, startId: start.startId };
}

async function dueStart(built: Daemon) {
  return vi.waitFor(async () => {
    const [start] = await built.chats.due();
    expect(start).toBeDefined();
    return start!;
  });
}

function said(words: string): Promise<PostedMessage> {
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
async function heardOut(): Promise<void> {
  await vi.waitFor(() => {
    expect([...slack.unacknowledged]).toEqual([]);
  });
}

function ask(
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
    agentCall: true,
    respond,
    ...over,
  });
  return { requestId, respond };
}

function announce(built: Daemon, runId: string): void {
  built.bus.publishRunStatus({
    runId,
    status: 'running',
    awaiting: 'approval',
  } as never);
}

/** What the agent says, and the end of its turn. */
async function answer(
  built: Daemon,
  runId: string,
  text: string,
): Promise<void> {
  await row(runId, 'message', { text }, 'assistant');
  await row(runId, 'turn_complete', {});
  await finish(built, runId);
}

/** Make every message look written that long ago. */
async function age(ms: number): Promise<void> {
  await orm.em
    .fork()
    .nativeUpdate(TriggerMessage, {}, { sentAt: new Date(Date.now() - ms) });
}

const shownIn = (threadTs: string): string[] =>
  slack.messages
    .filter((message) => message.threadTs === threadTs)
    .map(({ shown }) => shown);

async function finish(built: Daemon, runId: string): Promise<void> {
  const em = orm.em.fork();
  await em.nativeUpdate(Run, { id: runId }, { status: 'completed' });
  built.bus.publishRunStatus({ runId, status: 'completed' } as never);
}

const states = async (): Promise<string[]> =>
  (await orm.em.fork().find(TriggerMessage, {})).map(({ state }) => state);

beforeEach(async () => {
  daemons = [];
  keychain = fakeKeychain();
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
  clearSecrets();
});

describe('setting Slack up', () => {
  it('connects to nothing before the user pastes the tokens', async () => {
    const built = daemon();
    built.connection.onApplicationBootstrap();
    expect(await built.connection.status()).toMatchObject({
      state: 'none',
      workspace: null,
      code: null,
    });
    expect(slack.connections).toBe(0);
  });

  it('keeps the tokens in the Keychain alone and out of every answer', async () => {
    const built = await ready();
    const status = JSON.stringify(await built.connection.status());
    const kept = JSON.stringify(await orm.em.fork().find(SlackConnection, {}));
    for (const token of [APP_TOKEN, BOT_TOKEN]) {
      expect(status).not.toContain(token);
      expect(kept).not.toContain(token);
      expect(redactSecrets(`sent ${token}`)).not.toContain(token);
      expect(
        keychain.calls.flatMap(({ args }) => args).join(' '),
      ).not.toContain(token);
    }
    expect([...keychain.items.keys()]).toEqual([
      expect.stringMatching(/^geniro\.slack\|/),
    ]);
  });

  it.each([
    ['auth.test', 'invalid_auth', 'SLACK_TOKEN_REFUSED'],
    ['apps.connections.open', 'not_allowed_token_type', 'SLACK_TOKEN_REFUSED'],
    ['auth.test', 'internal_error', 'SLACK_UNREACHABLE'],
  ])('keeps nothing when %s answers %s', async (method, error, code) => {
    slack.refusals.set(method, error);
    const built = daemon();
    await expect(built.connection.connect(TOKENS)).rejects.toMatchObject({
      errorCode: code,
    });
    expect(keychain.items.size).toBe(0);
    expect((await built.connection.status()).state).toBe('none');
  });

  it('refuses tokens pasted into each other’s field without repeating them, in the answer or as an invalid body', async () => {
    const swapped = { appToken: BOT_TOKEN, botToken: APP_TOKEN };
    expect(SaveSlackTokensDto.schema.safeParse(swapped).success).toBe(true);
    const refusal: unknown = await daemon()
      .connection.connect(swapped)
      .catch((error: unknown) => error);
    expect(refusal).toMatchObject({ errorCode: 'SLACK_TOKEN_SHAPE' });
    expect(JSON.stringify(refusal) + String(refusal)).not.toContain(BOT_TOKEN);
  });

  it('refuses an app that lacks a permission, by its name', async () => {
    slack.scopes = ['chat:write'];
    await expect(daemon().connection.connect(TOKENS)).rejects.toThrow(
      /im:history/,
    );
  });

  it('takes new tokens for the same workspace and refuses another one', async () => {
    const built = await ready();
    await built.connection.connect(TOKENS);
    expect((await built.connection.status()).owner?.userId).toBe(OWNER);
    expect(await built.triggers.list()).toHaveLength(1);

    slack.teamId = 'T2';
    await expect(built.connection.connect(TOKENS)).rejects.toMatchObject({
      errorCode: 'SLACK_OTHER_WORKSPACE',
    });
  });

  it('starts one project’s work from a place, asking first when no permissions are named', async () => {
    const built = await ready();
    const place = {
      source: 'slack',
      projectId: project.id,
      placeName: '#dev',
      place: 'C1',
      target: { agentKind: 'claude' },
    } as const;
    expect((await built.triggers.create(place)).target.approval).toBe('ask');
    await expect(built.triggers.create(place)).rejects.toMatchObject({
      errorCode: 'TRIGGER_PLACE_TAKEN',
    });
  });

  it('says so when the two tokens belong to different apps', async () => {
    const built = await ready();
    slack.write(OWNER, 'hello', { botUser: 'UOTHERBOT' });
    await vi.waitFor(async () => {
      expect(await built.connection.status()).toMatchObject({
        state: 'failed',
        problem: expect.stringContaining('different Slack apps') as string,
      });
    });
  });

  it('forgets the tokens, the owner and the places on Disconnect, and keeps the chat', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    await built.connection.disconnect();
    expect(keychain.items.size).toBe(0);
    expect(await built.triggers.list()).toEqual([]);
    expect(await built.connection.status()).toMatchObject({
      state: 'none',
      owner: null,
    });
    expect(await states()).toEqual([]);
    expect(await orm.em.fork().count(Run, { id: runId })).toBe(1);
    await vi.waitFor(() => {
      expect(slack.openConnections()).toBe(0);
    });
  });

  it('connects again by itself after a restart, but not in a profile the database was copied to', async () => {
    (await ready()).close();
    await vi.waitFor(() => {
      expect(slack.openConnections()).toBe(0);
    });
    const before = slack.connections;

    const copy = daemon(randomUUID());
    copy.connection.onApplicationBootstrap();
    expect((await copy.connection.status()).state).toBe('none');

    const again = daemon();
    again.connection.onApplicationBootstrap();
    await connected(again);
    expect(slack.connections).toBe(before + 1);
  });
});

describe('staying connected', () => {
  it('connects again after the connection drops, and loses no message sent meanwhile', async () => {
    const built = await ready();
    slack.dropConnections();
    await vi.waitFor(() => {
      expect(slack.openConnections()).toBe(1);
    });
    await connected(built);
    slack.write(OWNER, 'still there?');
    expect((await dueStart(built)).name).toBe('still there?');
  });

  it('opens the next connection before Slack closes the old one', async () => {
    await ready();
    slack.send({ type: 'disconnect', reason: 'refresh_requested' });
    await vi.waitFor(() => {
      expect(slack.openConnections()).toBe(2);
    });
  });

  it('stops and says why when Socket Mode is switched off or the token is revoked', async () => {
    const built = await ready();
    slack.send({ type: 'disconnect', reason: 'link_disabled' });
    await vi.waitFor(async () => {
      expect((await built.connection.status()).state).toBe('failed');
    });

    await built.connection.connect(TOKENS);
    await connected(built);
    slack.refusals.set('apps.connections.open', 'token_revoked');
    slack.dropConnections();
    await vi.waitFor(async () => {
      expect(await built.connection.status()).toMatchObject({
        state: 'failed',
        problem: 'the Slack token was revoked',
      });
    });
  });
});

describe('who may write', () => {
  it('makes the sender of the code the owner, once', async () => {
    const built = daemon();
    const { code } = await built.connection.connect(TOKENS);
    await connected(built);
    slack.write(STRANGER, 'AAAAAAAAAA');
    await heardOut();
    expect((await built.connection.status()).owner).toBeNull();

    slack.write(OWNER, ` ${code!.value.toLowerCase()} `);
    await said('This is your Geniro now');
    slack.write(STRANGER, code!.value);
    await heardOut();
    expect(await built.connection.status()).toMatchObject({
      owner: { userId: OWNER },
      code: null,
    });
  });

  it('takes no code from a channel, where others read it', async () => {
    const built = daemon();
    const { code } = await built.connection.connect(TOKENS);
    await connected(built);
    slack.write(OWNER, code!.value, { channel: 'C1' });
    await heardOut();
    expect((await built.connection.status()).owner).toBeNull();
  });

  it('starts nothing, answers nothing and keeps nothing for a second person, in a direct message or a channel', async () => {
    const built = await ready();
    await built.triggers.create({
      source: 'slack',
      projectId: project.id,
      place: 'C1',
      placeName: '#dev',
    });
    const before = slack.messages.length;
    slack.write(STRANGER, 'delete the repository');
    slack.write(STRANGER, '<@UBOT> delete the repository', { channel: 'C1' });
    slack.write(OWNER, 'from another workspace', {
      event: { user_team: 'T9' },
    });
    await heardOut();
    expect(await built.chats.due()).toEqual([]);
    expect(await states()).toEqual([]);
    expect(slack.messages).toHaveLength(before);
  });

  it('gives the agent nothing a second person writes in the owner’s thread', async () => {
    const built = await ready();
    const { ts } = await chatFromSlack(built);
    slack.write(STRANGER, 'push it to main', { threadTs: ts });
    await heardOut();
    expect(built.sendMessage).not.toHaveBeenCalled();
  });

  it('takes the owner’s Deny after a second person pressed Allow', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    const { respond } = ask(built, runId);
    announce(built, runId);
    const card = await said('pnpm test');

    slack.press(STRANGER, card, 'geniro:allow');
    slack.press(OWNER, card, 'geniro:deny');
    await said('Denied.');
    expect(respond).toHaveBeenCalledExactlyOnceWith(false);
    expect(card.buttons).toEqual([]);
  });
});

describe('starting a chat', () => {
  it('starts one chat in the trigger’s project from the owner’s words, and says so in the same thread', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    expect(built.startProjectRun).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        projectId: project.id,
        prompt: 'fix the login',
        worktree: expect.stringMatching(/^sched-msg-/) as string,
      }),
    );
    expect(await orm.em.fork().count(Run, { id: runId })).toBe(1);
    expect(await built.chats.due()).toEqual([]);
    expect((await said('Working on it in Shop')).threadTs).toBe(ts);
  });

  it('starts one chat however often Slack sends the event', async () => {
    const built = await ready();
    const { ts } = slack.write(OWNER, 'fix the login');
    slack.write(OWNER, 'fix the login', { ts });
    await heardOut();
    const [first, ...others] = await built.chats.due();
    expect(others).toEqual([]);
    await built.chats.start(first!.startId, START);
    slack.write(OWNER, 'fix the login', { ts });
    await heardOut();
    expect(await built.chats.due()).toEqual([]);
    expect(built.sendMessage).not.toHaveBeenCalled();
  });

  it('refuses a second start of the same message', async () => {
    const built = await ready();
    slack.write(OWNER, 'fix the login');
    const { startId } = await dueStart(built);
    await built.chats.start(startId, START);
    await expect(built.chats.start(startId, START)).rejects.toMatchObject({
      errorCode: 'TRIGGER_START_TAKEN',
    });
    expect(built.startProjectRun).toHaveBeenCalledOnce();
  });

  it('takes a mention in a channel that was set up, and says so where one was not', async () => {
    const built = await ready();
    slack.write(OWNER, '<@UBOT> check the build', { channel: 'C1' });
    await said('This channel does not start work yet');
    await built.triggers.create({
      source: 'slack',
      projectId: project.id,
      place: 'C1',
      placeName: '#dev',
    });
    slack.write(OWNER, '<@UBOT> check the build', { channel: 'C1' });
    expect((await dueStart(built)).name).toBe('check the build');
  });

  it('asks before it runs a message older than ten minutes, and runs it on the press alone', async () => {
    const built = await ready();
    slack.write(OWNER, 'deploy it', { ts: slack.ts(HOUR_MS) });
    const card = await said('more than ten minutes old');
    expect(await built.chats.due()).toEqual([]);
    slack.press(STRANGER, card, 'geniro:skip');
    slack.press(OWNER, card, 'geniro:run');
    expect((await dueStart(built)).name).toBe('deploy it');
  });

  it('never runs an old message the owner skipped', async () => {
    const built = await ready();
    slack.write(OWNER, 'deploy it', { ts: slack.ts(HOUR_MS) });
    const card = await said('more than ten minutes old');
    slack.press(OWNER, card, 'geniro:skip');
    await said('Skipped.');
    expect(await built.chats.due()).toEqual([]);
    expect(await states()).toEqual(['skipped']);
  });

  it('asks about a message that waited in a closed Geniro instead of running it late', async () => {
    const built = await ready();
    slack.write(OWNER, 'deploy it');
    await dueStart(built);
    expect(await built.chats.due(new Date(Date.now() + HOUR_MS))).toEqual([]);
    await said('more than ten minutes old');
  });

  it('says why a start failed', async () => {
    const built = await ready();
    slack.write(OWNER, 'fix the login');
    const { startId } = await dueStart(built);
    await built.chats.startFailed(startId, 'the disk is full');
    await said('Could not start: the disk is full');
    expect(await built.chats.due()).toEqual([]);
  });

  it('lets a start’s worktree go only once no chat stands in it', async () => {
    const built = await ready();
    slack.write(OWNER, 'fix the login');
    const { startId } = await dueStart(built);
    expect(await built.chats.finishedStarts([startId])).toEqual([]);
    await built.chats.startFailed(startId, 'no');
    expect(await built.chats.finishedStarts([startId])).toEqual([startId]);
  });
});

describe('answering from Slack', () => {
  it('brings the result back to the thread it was asked in, and nobody is notified by it', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await row(
      runId,
      'message',
      { text: `Fixed, see <!channel>. Key ${BOT_TOKEN}` },
      'assistant',
    );
    await row(runId, 'turn_complete', {});
    await finish(built, runId);
    const answer = await said('Fixed, see');
    expect(answer.threadTs).toBe(ts);
    expect(answer.shown).not.toContain('<!channel>');
    expect(answer.shown).not.toContain(BOT_TOKEN);

    await finish(built, runId);
    await heardOut();
    expect(
      slack.messages.filter(({ shown }) => shown.includes('Fixed, see')),
    ).toHaveLength(1);
  });

  it('sends a reply in the thread to the same chat, and waits while the chat is busy', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    built.sendMessage.mockRejectedValueOnce(
      new ConflictException('RUN_BUSY', 'busy'),
    );
    slack.write(OWNER, 'and the logout', { threadTs: ts });
    await vi.waitFor(() => {
      expect(built.sendMessage).toHaveBeenCalledOnce();
    });
    expect(await states()).toContain('queued');
    await finish(built, runId);
    await vi.waitFor(() => {
      expect(built.sendMessage).toHaveBeenCalledTimes(2);
    });
    expect(built.sendMessage.mock.calls[1]!.slice(0, 2)).toEqual([
      runId,
      'and the logout',
    ]);
    expect(built.startProjectRun).toHaveBeenCalledOnce();
  });

  it.each(['button', 'reply'])('answers a question by %s', async (way) => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    const { requestId, respond } = ask(built, runId, {
      question: true,
      agentCall: undefined,
    });
    await row(runId, 'approval_request', {
      id: requestId,
      questions: [
        {
          question: 'Which database?',
          options: [{ label: 'Postgres' }, { label: 'SQLite' }],
        },
      ],
    });
    announce(built, runId);
    const card = await said('Which database?');
    if (way === 'button') {
      slack.press(OWNER, card, 'geniro:pick:1');
    } else {
      slack.write(OWNER, 'SQLite', { threadTs: ts });
    }
    await vi.waitFor(() => {
      expect(respond).toHaveBeenCalledExactlyOnceWith(true, 'SQLite');
    });
    expect(built.sendMessage).not.toHaveBeenCalled();
  });

  it('takes several answers at once, and none until every question has one', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    const { requestId, respond } = ask(built, runId, {
      question: true,
      agentCall: undefined,
    });
    await row(runId, 'approval_request', {
      id: requestId,
      questions: [
        {
          question: 'Where?',
          options: [{ label: 'Here' }, { label: 'There' }],
        },
        {
          question: 'What?',
          multiSelect: true,
          options: [{ label: 'Tests' }, { label: 'Docs' }],
        },
      ],
    });
    announce(built, runId);
    const card = await said('Where?');
    const where = {
      'question:0': { 'geniro:select': { selected_option: { value: '1' } } },
    };
    slack.press(OWNER, card, 'geniro:send', where);
    await said('Answer every question first');
    expect(respond).not.toHaveBeenCalled();

    slack.press(OWNER, card, 'geniro:send', {
      ...where,
      'question:1': {
        'geniro:select': {
          selected_options: [{ value: '0' }, { value: '1' }],
        },
      },
    });
    await vi.waitFor(() => {
      expect(respond).toHaveBeenCalledOnce();
    });
    const answer = respond.mock.calls[0]![1]!;
    expect(answer).toContain('There');
    expect(answer).toContain('Tests, Docs');
  });

  it('gives the agent leave on Allow', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    const { respond } = ask(built, runId);
    announce(built, runId);
    slack.press(OWNER, await said('pnpm test'), 'geniro:allow');
    expect((await said('Allowed.')).shown).toBe('Bash: pnpm test\nAllowed.');
    expect(respond).toHaveBeenCalledExactlyOnceWith(true);
  });

  it.each([
    ['too long to be shown whole', { input: { command: 'x'.repeat(5000) } }],
    ['not an agent’s own call', { agentCall: undefined }],
  ])('offers no buttons for a request that is %s', async (_, over) => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    ask(built, runId, over);
    announce(built, runId);
    expect((await said('waiting for you in Geniro')).buttons).toEqual([]);
  });

  it('shows every other value of the call under its name, one of several lines quoted', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    ask(built, runId, {
      input: { command: 'rm x', description: 'Clean', note: 'a\ntimeout: 1' },
    });
    announce(built, runId);
    expect((await said('rm x')).shown).toContain(
      'rm x\n\ndescription: Clean\nnote: "a\\ntimeout: 1"',
    );
  });

  it('writes out characters that would hide a part of the command', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    ask(built, runId, { input: { command: 'rm \u202e/pmt/ x' } });
    announce(built, runId);
    expect((await said('rm ')).shown).toContain('\\u{202e}');
  });

  it('takes the buttons away once the card was answered in Geniro, and a late press does nothing', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    const { requestId, respond } = ask(built, runId);
    announce(built, runId);
    const card = await said('pnpm test');
    const stale = { ...card };
    built.approvals.resolve(runId, requestId, false);
    announce(built, runId);
    await said('Answered in Geniro');
    slack.press(OWNER, stale, 'geniro:allow');
    slack.write(OWNER, 'one more thing');
    await dueStart(built);
    expect(respond).toHaveBeenCalledExactlyOnceWith(false);
  });

  it('tells after a restart what ended while Slack was out of reach', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    built.close();
    await row(runId, 'message', { text: 'All done now' }, 'assistant');
    await row(runId, 'turn_complete', {});
    await orm.em
      .fork()
      .nativeUpdate(Run, { id: runId }, { status: 'completed' });
    const again = daemon();
    again.connection.onApplicationBootstrap();
    await said('All done now');
  });
});

const messagesOf = (runId: string) =>
  orm.em.fork().find(Item, { runId, kind: 'message', role: 'user' });

/** A start Geniro was stopped in the middle of. */
const never = new Promise<never>(() => {});

/** Something the user writes to the chat in Geniro, and the turn it begins. */
async function writeInGeniro(runId: string, text: string): Promise<void> {
  await row(runId, 'message', { text, clientMessageId: 'web-1' }, 'user');
  await orm.em.fork().nativeUpdate(Run, { id: runId }, { status: 'running' });
}

/** A question of the agent's with its options, shown in the thread. */
async function question(
  built: Daemon,
  runId: string,
  questions: object[] = [
    {
      question: 'Which database?',
      options: [{ label: 'Postgres' }, { label: 'SQLite' }],
    },
  ],
) {
  const asked = ask(built, runId, { question: true, agentCall: undefined });
  await row(runId, 'approval_request', { id: asked.requestId, questions });
  announce(built, runId);
  return asked;
}

describe('a connection that is not this one’s any more', () => {
  it('starts nothing that waits in a database copied to another profile, and forgets it when that one connects', async () => {
    const built = await ready();
    slack.write(OWNER, 'deploy it');
    const { startId } = await dueStart(built);
    built.close();

    const copy = daemon(randomUUID());
    copy.connection.onApplicationBootstrap();
    expect(await copy.chats.due()).toEqual([]);
    await expect(copy.chats.start(startId, START)).rejects.toMatchObject({
      errorCode: 'TRIGGER_SOURCE_AWAY',
    });
    expect(copy.startProjectRun).not.toHaveBeenCalled();

    await copy.connection.connect(TOKENS);
    await connected(copy);
    expect(await copy.chats.due()).toEqual([]);
    expect((await copy.connection.status()).owner).toBeNull();
    expect(await copy.triggers.list()).toEqual([]);
  });

  it('forgets the conversations of an app whose tokens were replaced by another app’s', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    slack.botUser = 'UBOT2';
    await built.connection.connect(TOKENS);
    await connected(built);
    expect(await orm.em.fork().count(TriggerThread, {})).toBe(0);
    expect(await built.triggers.list()).toHaveLength(1);
    expect(await orm.em.fork().count(Run, { id: runId })).toBe(1);
  });

  it('hears nothing more once Disconnect began, and lets the user finish one the Keychain held up', async () => {
    const built = await ready();
    keychain.answering = false;
    await expect(built.connection.disconnect()).rejects.toThrow();
    expect((await built.connection.status()).state).toBe('failed');
    expect(await built.chats.due()).toEqual([]);
    await vi.waitFor(() => {
      expect(slack.openConnections()).toBe(0);
    });

    keychain.answering = true;
    await built.connection.disconnect();
    expect((await built.connection.status()).state).toBe('none');
    expect(keychain.items.size).toBe(0);
  });

  it('keeps the working tokens when the Keychain refuses new ones, and nothing of a first connection', async () => {
    const first = daemon();
    keychain.answering = false;
    await expect(first.connection.connect(TOKENS)).rejects.toThrow();
    expect((await first.connection.status()).state).toBe('none');
    expect(await orm.em.fork().count(SlackConnection, {})).toBe(0);

    keychain.answering = true;
    const built = await ready();
    keychain.answering = false;
    slack.botUser = 'UBOT2';
    await expect(built.connection.connect(TOKENS)).rejects.toThrow();
    expect(
      (await orm.em.fork().find(SlackConnection, {})).map(
        ({ botUserId }) => botUserId,
      ),
    ).toEqual(['UBOT']);
    expect((await built.connection.status()).state).toBe('connected');
  });
});

describe('what is told in Slack', () => {
  it.each(['agent', 'team'])(
    'keeps out of Slack the answer of a turn the user wrote to in Geniro as well, for one %s',
    async (kind) => {
      const built = await ready();
      if (kind === 'team') {
        const [place] = await built.triggers.list();
        await built.triggers.update(place!.id, {
          target: { teamSlug: 'crew' },
        });
      }
      const { runId, ts } = await chatFromSlack(built);
      await writeInGeniro(runId, 'and between us');
      await answer(built, runId, 'a private answer');
      await said('You went on with this chat in Geniro');

      slack.write(OWNER, 'back here', { threadTs: ts });
      const sent = kind === 'team' ? built.sendToTeam : built.sendMessage;
      await vi.waitFor(() => {
        expect(sent).toHaveBeenCalledOnce();
      });
      await answer(built, runId, 'a public answer');
      await said('a public answer');
      expect(shownIn(ts).join()).not.toContain('private');
    },
  );

  it('never adds a reply from Slack to a turn begun in Geniro: it waits for a turn of its own', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await answer(built, runId, 'First done');
    await said('First done');
    await writeInGeniro(runId, 'a private matter');
    slack.write(OWNER, 'and the logout', { threadTs: ts });
    await heardOut();
    announce(built, runId);
    await vi.waitFor(async () => {
      expect(await states()).toContain('queued');
    });
    expect(await messagesOf(runId)).toHaveLength(2);

    await answer(built, runId, 'a private answer');
    await vi.waitFor(async () => {
      expect(await messagesOf(runId)).toHaveLength(3);
    });
    await answer(built, runId, 'Logout done');
    await said('Logout done');
    expect(shownIn(ts).join()).not.toContain('private');
  });

  it('tells both answers when a second message came before the first was answered', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    slack.write(OWNER, 'and the logout', { threadTs: ts });
    await vi.waitFor(async () => {
      expect(await messagesOf(runId)).toHaveLength(2);
    });
    // The rows as they came in when both were answered at once.
    await row(runId, 'message', { text: 'Login done' }, 'assistant');
    await row(runId, 'message', { text: 'Logout done' }, 'assistant');
    await row(runId, 'turn_complete', {});
    await row(runId, 'turn_complete', {});
    await finish(built, runId);
    await said('Logout done');
    await vi.waitFor(async () => {
      const [thread] = await orm.em.fork().find(TriggerThread, { runId });
      expect(thread!.repliedSeq).toBe(5);
    });
    expect(shownIn(ts).join()).toContain('Login done');
    expect(shownIn(ts).join()).not.toContain('without a message');
  });

  it('tells every turn that ended while Slack was out of reach, in order', async () => {
    const built = await ready();
    const { runId, ts, startId } = await chatFromSlack(built);
    built.close();
    await row(runId, 'message', { text: 'Login done' }, 'assistant');
    await row(runId, 'turn_complete', {});
    await row(
      runId,
      'message',
      { text: 'and the logout', clientMessageId: startId },
      'user',
    );
    await row(runId, 'message', { text: 'Logout done' }, 'assistant');
    await row(runId, 'turn_complete', {});
    await orm.em
      .fork()
      .nativeUpdate(Run, { id: runId }, { status: 'completed' });
    const again = daemon();
    again.connection.onApplicationBootstrap();
    await said('Logout done');
    expect(shownIn(ts).filter((shown) => shown.endsWith(' done'))).toEqual([
      'Login done',
      'Logout done',
    ]);
  });

  it('writes a card again when Slack’s word that it has it was lost, and takes a press on either copy', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    const { respond } = ask(built, runId);
    slack.mishaps.set('chat.postMessage', 'lost');
    announce(built, runId);
    const lost = await said('pnpm test');
    await vi.waitFor(() => {
      expect(slack.mishaps.size).toBe(0);
    });
    announce(built, runId);
    const copies = await vi.waitFor(() => {
      const found = slack.messages.filter(({ buttons }) => buttons.length > 0);
      expect(found).toHaveLength(2);
      return found;
    });
    slack.press(OWNER, lost, 'geniro:allow');
    await vi.waitFor(() => {
      expect(copies.map(({ shown }) => shown)).toEqual([
        'Bash: pnpm test\nAllowed.',
        'Bash: pnpm test\nAllowed.',
      ]);
    });
    expect(respond).toHaveBeenCalledExactlyOnceWith(true);
  });

  it('tells Slack a press arrived only once it counted', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    ask(built, runId);
    announce(built, runId);
    const card = await said('pnpm test');
    let count!: () => void;
    const press = vi.spyOn(built.chats, 'press').mockReturnValue(
      new Promise<void>((resolve) => {
        count = resolve;
      }),
    );
    slack.press(OWNER, card, 'geniro:allow');
    await vi.waitFor(() => {
      expect(press).toHaveBeenCalledOnce();
    });
    const { ts } = slack.write(OWNER, 'something else');
    await vi.waitFor(() => {
      expect([...slack.unacknowledged].some((id) => id.startsWith('e-'))).toBe(
        false,
      );
    });
    expect(ts).toBeDefined();
    expect(slack.unacknowledged.size).toBe(1);
    count();
    await heardOut();
  });

  it('masks a registered secret in a question, its choices, the outcome and a failure', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    await question(built, runId, [
      {
        question: `Use ${BOT_TOKEN}?`,
        options: [
          { label: 'Yes', description: `sends ${BOT_TOKEN}` },
          { label: 'No' },
        ],
      },
    ]);
    const card = await said('Use ');
    expect(card.shown).toContain('sends ');
    expect(JSON.stringify(slack.messages)).not.toContain(BOT_TOKEN);
    slack.press(OWNER, card, 'geniro:pick:1');
    await said('Answered: No');
    slack.write(OWNER, 'next');
    const { startId } = await dueStart(built);
    await built.chats.startFailed(startId, `refused ${BOT_TOKEN}`);
    await said('Could not start');
    expect(JSON.stringify(slack.messages)).not.toContain(BOT_TOKEN);
  });

  it('leaves to Geniro a question whose choice is a secret', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    await question(built, runId, [
      { question: 'Which key?', options: [{ label: BOT_TOKEN }] },
    ]);
    expect((await said('waiting for you in Geniro')).buttons).toEqual([]);
    expect(JSON.stringify(slack.messages)).not.toContain(BOT_TOKEN);
  });
});

describe('a start that is cut off or overtaken', () => {
  it.each(['before', 'after'])(
    'goes on with the chat it had made when Geniro stopped %s its first message, instead of asking to start another',
    async (when) => {
      const built = await ready();
      const { ts } = slack.write(OWNER, 'fix the login');
      const { startId } = await dueStart(built);
      const make = built.startProjectRun.getMockImplementation()!;
      let made: string | null = null;
      built.startProjectRun.mockImplementation(async (input) => {
        made =
          when === 'after'
            ? (await make(input)).runId
            : (await seedRun({ id: input.runId, status: 'completed' })).id;
        return never;
      });
      void built.chats.start(startId, START);
      await vi.waitFor(() => {
        expect(made).not.toBeNull();
      });
      built.close();

      const again = daemon();
      again.connection.onApplicationBootstrap();
      await connected(again);
      await vi.waitFor(async () => {
        expect(await states()).toEqual(['delivered']);
      });
      expect((await messagesOf(made!)).map(({ payload }) => payload)).toEqual([
        expect.stringContaining('fix the login'),
      ]);
      await answer(again, made!, 'Login done');
      expect((await said('Login done')).threadTs).toBe(ts);
      expect(await again.chats.due()).toEqual([]);
      expect(shownIn(ts).join()).not.toContain('Run it now');
    },
  );

  it('asks again when Geniro stopped before the chat was made', async () => {
    const built = await ready();
    slack.write(OWNER, 'fix the login');
    const { startId } = await dueStart(built);
    built.startProjectRun.mockReturnValue(never);
    void built.chats.start(startId, START);
    await vi.waitFor(async () => {
      expect(await states()).toEqual(['starting']);
    });
    built.close();
    const again = daemon();
    again.connection.onApplicationBootstrap();
    await said('Run it now');
    expect(await again.chats.due()).toEqual([]);
  });

  it('starts nothing that grew old while its copy of the code was made, until its owner says so', async () => {
    const built = await ready();
    slack.write(OWNER, 'deploy it');
    const { startId } = await dueStart(built);
    await age(HOUR_MS);
    await expect(built.chats.start(startId, START)).rejects.toMatchObject({
      errorCode: 'TRIGGER_START_LATE',
    });
    expect(built.startProjectRun).not.toHaveBeenCalled();
    slack.press(OWNER, await said('Run it now'), 'geniro:run');
    await dueStart(built);
    await built.chats.start(startId, START);
    expect(built.startProjectRun).toHaveBeenCalledOnce();
  });

  it('asks about a reply that waited too long for a turn of the user’s own in Geniro', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await answer(built, runId, 'First done');
    await said('First done');
    await writeInGeniro(runId, 'a private matter');
    slack.write(OWNER, 'deploy it', { threadTs: ts });
    await heardOut();
    await age(HOUR_MS);
    await answer(built, runId, 'a private answer');
    const card = await said('Run it now');
    expect(built.sendMessage).not.toHaveBeenCalled();
    slack.press(OWNER, card, 'geniro:run');
    await vi.waitFor(() => {
      expect(built.sendMessage).toHaveBeenCalledOnce();
    });
  });

  it.each(['place', 'project'])(
    'never starts in a copy of the wrong code when the %s was pointed elsewhere meanwhile',
    async (what) => {
      const built = await ready();
      slack.write(OWNER, 'fix the login');
      const { startId } = await dueStart(built);
      const projects = new ProjectDao(orm.em);
      if (what === 'place') {
        const other = await projects.create({
          name: 'Other',
          folder: '/tmp/other',
          agentId: 'builder',
        });
        const [place] = await built.triggers.list();
        await built.triggers.update(place!.id, { projectId: other.id });
      } else {
        await orm.em
          .fork()
          .nativeUpdate(Project, { id: project.id }, { folder: '/tmp/other' });
      }
      await expect(built.chats.start(startId, START)).rejects.toMatchObject({
        errorCode: 'TRIGGER_CHANGED',
      });
      expect(built.startProjectRun).not.toHaveBeenCalled();
    },
  );
});

describe('a message beside a question', () => {
  it('never answers a question asked after it was written, and reaches the agent once that one is answered', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    built.sendMessage.mockRejectedValueOnce(
      new ConflictException('RUN_BUSY', 'busy'),
    );
    slack.write(OWNER, 'and the logout', { threadTs: ts });
    await vi.waitFor(() => {
      expect(built.sendMessage).toHaveBeenCalledOnce();
    });
    const { respond } = await question(built, runId);
    const card = await said('Which database?');
    announce(built, runId);
    await heardOut();
    expect(respond).not.toHaveBeenCalled();

    slack.press(OWNER, card, 'geniro:pick:0');
    await vi.waitFor(async () => {
      expect((await messagesOf(runId)).at(-1)!.payload).toContain('logout');
    });
    expect(respond).toHaveBeenCalledExactlyOnceWith(true, 'Postgres');
  });

  it('says a card of several questions is not answered in words, and keeps what was written for the agent', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    const options = [{ label: 'Here' }, { label: 'There' }];
    const { respond } = await question(built, runId, [
      { question: 'Where?', options },
      { question: 'Where next?', options },
    ]);
    await said('Where next?');
    slack.write(OWNER, 'Here', { threadTs: ts });
    await said('waits for an answer first');
    expect(respond).not.toHaveBeenCalled();
    expect(await states()).toContain('queued');
  });
});

describe('a place, an owner or a folder that is gone', () => {
  it.each(['switched off', 'deleted'])(
    'takes no message, reply or press from a place that was %s',
    async (how) => {
      const built = await ready();
      const { runId, ts } = await chatFromSlack(built);
      const { respond } = ask(built, runId);
      announce(built, runId);
      const card = await said('pnpm test');
      const [place] = await built.triggers.list();
      await (how === 'deleted'
        ? built.triggers.remove(place!.id)
        : built.triggers.update(place!.id, { enabled: false }));

      slack.write(OWNER, 'go on', { threadTs: ts });
      slack.write(OWNER, 'start anew');
      slack.press(OWNER, card, 'geniro:allow');
      await heardOut();
      await vi.waitFor(() => {
        expect(
          shownIn(ts).filter((shown) => shown.includes('switched off')),
        ).toHaveLength(2);
      });
      expect(respond).not.toHaveBeenCalled();
      expect(built.sendMessage).not.toHaveBeenCalled();
      expect(await built.chats.due()).toEqual([]);
      expect(await orm.em.fork().count(Run, { id: runId })).toBe(1);
    },
  );

  it('hands a new owner neither the threads nor the open requests of the one before', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    const { respond } = ask(built, runId);
    announce(built, runId);
    const card = { ...(await said('pnpm test')) };
    const { code } = await built.connection.issueCode();
    slack.write(STRANGER, code!.value, { channel: 'D2' });
    await vi.waitFor(async () => {
      expect((await built.connection.status()).owner?.userId).toBe(STRANGER);
    });
    await said('Answer this one in Geniro');
    slack.press(STRANGER, card, 'geniro:allow');
    slack.write(STRANGER, 'go on', { threadTs: ts });
    await heardOut();
    expect(respond).not.toHaveBeenCalled();
    expect(built.sendMessage).not.toHaveBeenCalled();
  });

  it('takes the code’s own message for no work when Slack sends it again', async () => {
    const built = daemon();
    const { code } = await built.connection.connect(TOKENS);
    await connected(built);
    await built.triggers.create({
      source: 'slack',
      projectId: project.id,
      place: DIRECT_PLACE,
      placeName: 'Direct messages',
    });
    const { ts } = slack.write(OWNER, code!.value);
    await said('This is your Geniro now');
    slack.write(OWNER, code!.value, { ts });
    await heardOut();
    expect(await built.chats.due()).toEqual([]);
    expect(await states()).toEqual([]);
  });

  it('keeps the code when the owner could not be saved, and takes none from another workspace', async () => {
    const built = daemon();
    const { code } = await built.connection.connect(TOKENS);
    await connected(built);
    slack.write(STRANGER, code!.value, { event: { user_team: 'T9' } });
    await heardOut();
    expect((await built.connection.status()).owner).toBeNull();

    vi.spyOn(built.owners, 'bind').mockRejectedValueOnce(new Error('disk'));
    const { ts } = slack.write(OWNER, code!.value);
    await vi.waitFor(() => {
      expect(built.owners.bind).toHaveBeenCalledOnce();
    });
    await vi.waitFor(async () => {
      expect((await built.connection.status()).code?.value).toBe(code!.value);
    });
    slack.write(OWNER, code!.value, { ts });
    await said('This is your Geniro now');
  });

  it('goes on nowhere else once the chat’s folder is gone, and says where it can', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await answer(built, runId, 'Done');
    await said('Done');
    rmSync(project.folder, { recursive: true, force: true });
    slack.write(OWNER, 'go on', { threadTs: ts });
    await said('Go on with it in Geniro');
    expect(built.sendMessage).not.toHaveBeenCalled();
  });
});

describe('when Slack takes no messages', () => {
  it('still passes on what the owner writes, says so on the page, and stops saying it once a message goes out', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await answer(built, runId, 'First done');
    await said('First done');
    slack.refusals.set('chat.postMessage', 'not_in_channel');
    await orm.em.fork().nativeUpdate(Run, { id: runId }, { status: 'running' });
    ask(built, runId);
    announce(built, runId);
    slack.write(OWNER, 'go on', { threadTs: ts });
    await vi.waitFor(() => {
      expect(built.sendMessage).toHaveBeenCalledOnce();
    });
    await vi.waitFor(async () => {
      expect(await built.connection.status()).toMatchObject({
        state: 'connected',
        problem: 'the bot is not in this channel',
      });
    });
    slack.refusals.clear();
    announce(built, runId);
    await vi.waitFor(async () => {
      expect((await built.connection.status()).problem).toBeNull();
    });
  });

  it('is not connected any more once the bot token is refused', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    slack.refusals.set('chat.postMessage', 'token_revoked');
    await answer(built, runId, 'Done');
    await vi.waitFor(async () => {
      expect(await built.connection.status()).toMatchObject({
        state: 'failed',
        problem: 'the Slack token was revoked',
      });
    });
  });

  it('waits as long as Slack asks, also when a proxy answers without JSON', async () => {
    slack.mishaps.set('chat.postMessage', 'busy');
    const port = new SlackPort(new SlackApiClient(baseUrl), BOT_TOKEN, vi.fn());
    await expect(
      port.post({ placeId: 'D1', rootId: '1' }, { kind: 'note', text: 'x' }),
    ).rejects.toMatchObject({ passing: true, retryAfterMs: 7_000 });
  });

  it('explains a file that came without words', async () => {
    const built = await ready();
    slack.write(OWNER, '', {
      event: { subtype: 'file_share', files: [{ id: 'F1' }] },
    });
    await said('Files are not passed on');
    expect(await built.chats.due()).toEqual([]);
  });

  it('takes its own renewal for no other connection, and tells of one that is', async () => {
    const built = await ready();
    slack.send({ type: 'disconnect', reason: 'refresh_requested' });
    await vi.waitFor(() => {
      expect(slack.openConnections()).toBe(2);
    });
    await connected(built);
    expect((await built.connection.status()).sharedWithAnother).toBe(false);
    slack.strangers = 1;
    slack.dropConnections();
    await vi.waitFor(async () => {
      expect((await built.connection.status()).sharedWithAnother).toBe(true);
    });
  });
});
