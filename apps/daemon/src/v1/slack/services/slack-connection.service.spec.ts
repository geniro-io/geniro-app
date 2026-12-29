import { randomUUID } from 'node:crypto';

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
  const senders = new TriggerSendersService(new TriggerOwnerDao(em), events);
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
  );

  const startProjectRun = vi.fn(async (_input: unknown) => {
    const run = await seedRun();
    return { runId: run.id };
  });
  const sendMessage = vi.fn(async (_runId: string, _text: string) => undefined);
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
    triggerDao,
    triggers,
    senders,
    ports,
    replies,
    projects,
    runs,
    { startProjectRun } as unknown as TaskRunsService,
    {
      sendMessage,
      noteInfo: async () => undefined,
    } as unknown as ChatService,
    {} as TeamExecutorService,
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
    startProjectRun,
    sendMessage,
    close: () => {
      connection.onModuleDestroy();
      chats.onModuleDestroy();
    },
  };
  daemons.push(built);
  return built;
}

async function seedRun(): Promise<Run> {
  const em = orm.em.fork();
  const run = Object.assign(new Run(), {
    id: randomUUID(),
    status: 'running',
    title: 'x',
    agentKind: 'claude',
  } as Run);
  em.persist(run);
  await em.flush();
  return run;
}

async function row(
  runId: string,
  seq: number,
  kind: Item['kind'],
  payload: unknown,
  role: Item['role'] = null,
): Promise<void> {
  const em = orm.em.fork();
  em.persist(
    Object.assign(new Item(), {
      id: randomUUID(),
      runId,
      seq,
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
  return { runId, ts };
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
    folder: '/tmp/shop',
    agentId: 'builder',
  });
});

afterEach(async () => {
  for (const built of daemons) {
    built.close();
  }
  await slack.stop();
  await orm.close(true);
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
    const card = await said('This came while Geniro was away');
    expect(await built.chats.due()).toEqual([]);
    slack.press(STRANGER, card, 'geniro:skip');
    slack.press(OWNER, card, 'geniro:run');
    expect((await dueStart(built)).name).toBe('deploy it');
  });

  it('never runs an old message the owner skipped', async () => {
    const built = await ready();
    slack.write(OWNER, 'deploy it', { ts: slack.ts(HOUR_MS) });
    const card = await said('This came while Geniro was away');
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
    await said('This came while Geniro was away');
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
    await row(runId, 1, 'message', { text: 'fix the login' }, 'user');
    await row(
      runId,
      2,
      'message',
      { text: `Fixed, see <!channel>. Key ${BOT_TOKEN}` },
      'assistant',
    );
    await row(runId, 3, 'turn_complete', {});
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
    await row(runId, 1, 'approval_request', {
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
    await row(runId, 1, 'approval_request', {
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

  it('keeps to Geniro what the user goes on with there', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    built.bus.publish({
      runId,
      item: {
        kind: 'message',
        role: 'user',
        memberId: null,
        payload: { text: 'a private matter' },
      },
    } as never);
    await vi.waitFor(async () => {
      const [thread] = await orm.em.fork().find(TriggerThread, { runId });
      expect(thread!.following).toBe(false);
    });
    const before = slack.messages.length;
    await row(runId, 1, 'message', { text: 'private answer' }, 'assistant');
    await row(runId, 2, 'turn_complete', {});
    await finish(built, runId);
    await heardOut();
    expect(slack.messages).toHaveLength(before);
  });

  it('tells after a restart what ended while Slack was out of reach', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    built.close();
    await row(runId, 1, 'message', { text: 'All done now' }, 'assistant');
    await row(runId, 2, 'turn_complete', {});
    await orm.em
      .fork()
      .nativeUpdate(Run, { id: runId }, { status: 'completed' });
    const again = daemon();
    again.connection.onApplicationBootstrap();
    await said('All done now');
  });
});
