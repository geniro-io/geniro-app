import { randomUUID } from 'node:crypto';
import { rmSync } from 'node:fs';

import { Logger } from '@nestjs/common';
import { ConflictException } from '@packages/common';
import { describe, expect, it, vi } from 'vitest';

import { LibraryPlacesService } from '../../agent-library/services/library-places.service';
import { redactSecrets, registerSecret } from '../../diagnostics/utils/redact';
import { ProjectDao } from '../../projects/dao/project.dao';
import { Project } from '../../projects/entity/project.entity';
import { Run } from '../../runs/entity/run.entity';
import { TriggerThread } from '../../triggers/entity/trigger-thread.entity';
import { TriggersModule } from '../../triggers/triggers.module';
import { DIRECT_PLACE, TriggerPostError } from '../../triggers/triggers.types';
import { APP_TOKEN, BOT_TOKEN } from '../__tests__/fake-slack';
import {
  age,
  announce,
  answer,
  ask,
  aTeam,
  baseUrl,
  breakTeam,
  chatFromSlack,
  connected,
  type Daemon,
  daemon,
  dueStart,
  finish,
  freshWorld,
  heardOut,
  held,
  HOUR_MS,
  keychain,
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
  row,
  said,
  seedRun,
  shownIn,
  slack,
  START,
  states,
  STRANGER,
  TEAM,
  TOKENS,
  turn,
  verdict,
  writeInGeniro,
} from '../__tests__/slack-world';
import { SaveSlackTokensDto } from '../dto/slack.dto';
import { SlackConnection } from '../entity/slack-connection.entity';
import { SlackPort } from './slack.port';
import { SlackApiClient } from './slack-api.client';

freshWorld();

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
      /may not .*Add .*im:history.* in Slack, then install it again/,
    );
  });

  it('refuses an app another computer listens on before anything is kept, and takes it once that one let go', async () => {
    slack.strangers = 1;
    const built = daemon();
    await expect(built.connection.connect(TOKENS)).rejects.toMatchObject({
      errorCode: 'SLACK_CONNECTED_ELSEWHERE',
    });
    expect(keychain.items.size).toBe(0);
    expect((await built.connection.status()).state).toBe('none');

    slack.strangers = 0;
    await built.connection.connect(TOKENS);
    await connected(built);
    expect((await built.connection.status()).sharedWithAnother).toBe(false);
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

  it('gives a place to one team, and a team only where it works', async () => {
    const built = await ready();
    library.push(aTeam({ id: 'away', name: 'Away', projectId: 'elsewhere' }));
    const place = {
      source: 'slack',
      teamSlug: TEAM,
      projectId: project.id,
      placeName: '#dev',
      place: 'C1',
    } as const;
    await expect(
      built.triggers.create({ ...place, teamSlug: 'away' }),
    ).rejects.toMatchObject({ errorCode: 'TEAM_NOT_HERE' });
    await built.triggers.create(place);
    await expect(built.triggers.create(place)).rejects.toMatchObject({
      errorCode: 'TRIGGER_PLACE_TAKEN',
    });
  });

  it('names the project’s own team where that one runs instead', async () => {
    const built = await ready();
    library.push(
      aTeam({
        id: 'crew-shop',
        name: 'Crew · Shop',
        projectId: project.id,
        basedOn: TEAM,
      }),
    );
    expect(await built.triggers.list()).toMatchObject([
      {
        team: { slug: TEAM },
        runs: { slug: 'crew-shop', name: 'Crew · Shop' },
      },
    ]);
  });

  it('counts a trigger as a use of the team that runs and of the one it belongs to', async () => {
    const built = await ready();
    library.push(
      aTeam({ id: 'crew-shop', projectId: project.id, basedOn: TEAM }),
    );
    const places = new LibraryPlacesService();
    new TriggersModule(places, built.triggers).onModuleInit();
    for (const id of [TEAM, 'crew-shop']) {
      expect(await places.of({ kind: 'team', id })).toMatchObject([
        { kind: 'trigger', name: 'a Slack trigger', projectId: project.id },
      ]);
    }
    expect(
      JSON.stringify(await places.of({ kind: 'team', id: TEAM })),
    ).not.toContain('Direct messages');
    expect(await places.of({ kind: 'team', id: 'other' })).toEqual([]);
  });

  it('names no team while a message would start none, and says why', async () => {
    const built = await ready();
    for (const id of ['one', 'two']) {
      library.push(aTeam({ id, projectId: project.id, basedOn: TEAM }));
    }
    expect(await built.triggers.list()).toMatchObject([
      { team: { slug: TEAM }, runs: null, problem: 'TEAM_SEVERAL_HERE' },
    ]);
  });

  it('says what to do about a team that cannot be put together', async () => {
    const built = await ready();
    breakTeam('No agent iris.');
    const [trigger] = await built.triggers.list();
    expect(trigger).toMatchObject({ runs: null });
    expect(trigger!.problem).toMatch(/^No agent iris\. .*fix/);
  });

  it('frees the place of a team whose file is gone', async () => {
    const built = await ready();
    library.splice(0, 1, aTeam({ id: 'other', name: 'Other' }));
    expect(await built.triggers.list()).toEqual([]);
    await built.triggers.create({
      source: 'slack',
      teamSlug: 'other',
      projectId: project.id,
      place: DIRECT_PLACE,
      placeName: 'Direct messages',
    });
    expect(await built.triggers.list()).toMatchObject([
      { team: { slug: 'other' } },
    ]);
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
      teamSlug: TEAM,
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
  it('starts one chat in the trigger’s project from the owner’s words, and says nothing before its answer', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    expect(built.startProjectRun).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        target: { teamSlug: TEAM },
        projectId: project.id,
        prompt: expect.stringMatching(/\n\nfix the login$/) as string,
        storedPrompt: 'fix the login',
        startedFrom: 'slack',
        worktree: expect.stringMatching(/^sched-msg-/) as string,
      }),
    );
    expect(await orm.em.fork().count(Run, { id: runId })).toBe(1);
    expect(await built.chats.due()).toEqual([]);
    await quiet();
    expect(shownIn(ts)).toEqual([]);
  });

  it('starts one chat however often Slack sends the event', async () => {
    const built = await ready();
    const { ts } = slack.write(OWNER, 'fix the login');
    slack.write(OWNER, 'fix the login', { ts });
    await heardOut();
    const [first, ...others] = await built.chats.due();
    expect(others).toEqual([]);
    expect(first).toMatchObject({
      projectId: project.id,
      folder: project.folder,
    });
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
      teamSlug: TEAM,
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
    const card = await said('Run it now');
    expect(await built.chats.due()).toEqual([]);
    slack.press(STRANGER, card, 'geniro:skip');
    slack.press(OWNER, card, 'geniro:run');
    expect((await dueStart(built)).name).toBe('deploy it');
  });

  it('never runs an old message the owner skipped', async () => {
    const built = await ready();
    slack.write(OWNER, 'deploy it', { ts: slack.ts(HOUR_MS) });
    const card = await said('Run it now');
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
    await said('Run it now');
  });

  it('says why a start failed', async () => {
    const built = await ready();
    const { ts } = slack.write(OWNER, 'fix the login');
    const { startId } = await dueStart(built);
    await built.chats.startFailed(startId, 'the disk is full');
    await said('Could not start: the disk is full');
    expect(await built.chats.due()).toEqual([]);
    await vi.waitFor(() => {
      expect(slack.statuses.get(ts)?.at(-1)).toBe('active');
    });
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
    expect((await said('only be answered')).buttons).toEqual([]);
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
    await said('No longer waits for an answer');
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

  it('refuses to turn to an app another computer listens on, and stays with the one it has', async () => {
    const built = await ready();
    await chatFromSlack(built);
    slack.strangers = 1;
    await expect(built.connection.connect(OTHER_TOKENS)).rejects.toMatchObject({
      errorCode: 'SLACK_CONNECTED_ELSEWHERE',
    });
    expect(await built.connection.status()).toMatchObject({
      state: 'connected',
      botName: 'geniro',
    });
    expect([...keychain.items.values()].join()).not.toContain(
      OTHER_TOKENS.botToken,
    );
    expect(await orm.em.fork().count(TriggerThread, {})).toBe(1);

    slack.strangers = 0;
    await built.connection.connect(OTHER_TOKENS);
    await connected(built);
    expect(await built.connection.status()).toMatchObject({
      botName: 'geniro2',
      sharedWithAnother: false,
    });
  });

  it('forgets the conversations of an app whose tokens were replaced by another app’s', async () => {
    const built = await ready();
    const { runId } = await chatFromSlack(built);
    await built.connection.connect(OTHER_TOKENS);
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

  it('connects by itself once a Keychain that did not answer at the start answers again', async () => {
    const built = await ready();
    built.close();
    keychain.answering = false;
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'Date'],
      shouldAdvanceTime: true,
    });
    try {
      const again = daemon();
      again.connection.onApplicationBootstrap();
      await vi.waitFor(async () => {
        expect(await again.connection.status()).toMatchObject({
          state: 'offline',
          problem: expect.stringContaining('Keychain') as string,
        });
      });
      keychain.answering = true;
      await vi.advanceTimersByTimeAsync(5 * 60_000);
      await connected(again);
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens one connection when it is asked to go on twice at once', async () => {
    const built = await ready();
    built.close();
    const opened = slack.asked.get('apps.connections.open')!;
    const again = daemon();
    const reading = held(again.secrets, 'read');
    again.connection.onApplicationBootstrap();
    await reading.reached();
    again.connection.reopen();
    reading.release();
    await connected(again);
    await again.connection.settled();
    await quiet();
    expect(slack.asked.get('apps.connections.open')).toBe(opened + 1);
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
    await expect(built.connection.connect(OTHER_TOKENS)).rejects.toThrow();
    expect(
      (await orm.em.fork().find(SlackConnection, {})).map(
        ({ botUserId }) => botUserId,
      ),
    ).toEqual(['UBOT']);
    expect((await built.connection.status()).state).toBe('connected');
  });
});

describe('what is told in Slack', () => {
  it('keeps out of Slack the answer of a turn the user wrote to in Geniro as well', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    await writeInGeniro(runId, 'and between us');
    await answer(built, runId, 'a private answer');
    await said('is not shown here');

    slack.write(OWNER, 'back here', { threadTs: ts });
    await vi.waitFor(() => {
      expect(built.sendMessage).toHaveBeenCalledOnce();
    });
    await answer(built, runId, 'a public answer');
    await said('a public answer');
    expect(shownIn(ts).join()).not.toContain('private');
  });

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

  /** The rows of a team's work as they come, each announced long before the team is through. */
  async function works(
    built: Daemon,
    { runId, ts }: { runId: string; ts: string },
    steps: readonly string[],
  ): Promise<void> {
    const memberId = 'lead';
    for (const step of steps) {
      if (step === 'write') {
        const before = (await messagesOf(runId)).length;
        slack.write(OWNER, 'and the logout', { threadTs: ts });
        await vi.waitFor(async () => {
          expect(await messagesOf(runId)).toHaveLength(before + 1);
        });
      } else if (step === 'read') {
        await row(runId, 'message_read', { deliveryId: 'd' });
      } else if (step === 'end') {
        await row(runId, 'turn_complete', { stopReason: 'end_turn' });
      } else if (step === 'tool') {
        await row(runId, 'tool_call', { id: 't', name: 'Bash', memberId });
      } else {
        await row(runId, 'message', { text: step }, 'assistant');
      }
      announce(built, runId);
      await quiet();
    }
    await row(runId, 'status', { nodeId: memberId, status: 'completed' });
    await row(runId, 'turn_complete', { stopReason: 'team_completed' });
    await finish(built, runId);
  }

  it.each([
    'I will check both, tool, The build is broken, tool, The tests pass, end',
    'I will check both, tool, The build is broken, end, tool, The tests pass, end',
    'The build is broken, The tests pass, end, end',
    'The build is broken, tool, tool, The tests pass, tool, end',
  ])(
    'tells a turn by its last message alone, wherever in the work a second message came: %s',
    async (work) => {
      const built = await ready();
      const steps = work.split(', ');
      for (let at = 0; at < steps.length; at += 1) {
        const chat = await chatFromSlack(built);
        await works(built, chat, steps.toSpliced(at, 0, 'write'));
        await vi.waitFor(() => {
          expect(shownIn(chat.ts), `written before step ${at}`).toEqual([
            'The tests pass',
          ]);
        });
      }
    },
  );

  it('tells only the last words of a team that was written to once, its question answered there or not', async () => {
    const built = await ready();
    const chat = await chatFromSlack(built);
    await works(built, chat, ['Looking', 'tool', 'Login done', 'end']);
    await said('Login done');

    const other = await chatFromSlack(built);
    const { requestId, respond } = await question(built, other.runId);
    await said('Which database?');
    slack.write(OWNER, 'SQLite', { threadTs: other.ts });
    await vi.waitFor(() => {
      expect(respond).toHaveBeenCalledOnce();
    });
    await verdict(other.runId, requestId, 'SQLite');
    await works(built, other, ['Looking', 'tool', 'Moved to it', 'end']);
    await said('Moved to it');
    expect(slack.messages.map(({ shown }) => shown).join()).not.toContain(
      'Looking',
    );
  });

  it.each([
    ['error', 'stopped with an error'],
    ['turn_cancelled', 'Stopped in Geniro'],
  ] as const)(
    'says what happened and how to go on after an %s, and none of the notes before it',
    async (kind, words) => {
      const built = await ready();
      const { runId, ts } = await chatFromSlack(built);
      await row(runId, 'message', { text: 'Looking' }, 'assistant');
      await row(runId, kind, {});
      await finish(built, runId);
      await said(words);
      expect(shownIn(ts)).toEqual([
        expect.stringMatching(new RegExp(`${words}.*Write here to`)) as string,
      ]);
    },
  );

  it('says which message the agent finished without having read', async () => {
    const built = await ready();
    const { runId, ts } = await chatFromSlack(built);
    slack.write(OWNER, 'and the logout', { threadTs: ts });
    const given = await vi.waitFor(async () => {
      const [, second] = await messagesOf(runId);
      return JSON.parse(second!.payload) as { deliveryId: string };
    });
    await row(runId, 'system', { unsentMessages: [given.deliveryId] });
    await answer(built, runId, 'Login done');
    await said('Login done');
    expect((await said('before it read this')).shown).toContain(
      'and the logout',
    );
    slack.write(OWNER, 'thanks', { threadTs: ts });
    await vi.waitFor(async () => {
      expect(await messagesOf(runId)).toHaveLength(3);
    });
    await answer(built, runId, 'You are welcome');
    await said('You are welcome');
    expect(
      shownIn(ts).filter((shown) => shown.includes('logout')),
    ).toHaveLength(1);
  });

  it('goes on where it was when Slack asks to wait between two messages of one telling', async () => {
    const built = await ready();
    const chat = await chatFromSlack(built);
    // Two lines of one text, cut where the line ends.
    const [first, second] = ['a'.repeat(8_000), 'b'.repeat(8_000)] as const;
    const port = built.ports.of('slack')!;
    const post = port.post.bind(port);
    let busy = true;
    vi.spyOn(port, 'post').mockImplementation((thread, view) => {
      if (busy && 'text' in view && view.text === second) {
        busy = false;
        throw new TriggerPostError('Slack asked to wait', true, 1);
      }
      return post(thread, view);
    });
    await works(built, chat, ['write', `${first}\n${second}`, 'end']);
    await said(second);
    announce(built, chat.runId);
    await quiet();
    expect(shownIn(chat.ts)).toEqual([first, second]);
  });

  it('writes on in another message what one has no room for, and cuts nothing', async () => {
    const built = await ready();
    const chat = await chatFromSlack(built);
    const lines = Array.from(
      { length: 700 },
      (_, at) => `line ${at} ${'c'.repeat(40)}`,
    ).join('\n');
    const endless = `${'d'.repeat(11_500)}\n\n\n${'e'.repeat(12_000)} the very end`;
    await works(built, chat, [
      'Looking',
      'tool',
      `${lines}\n${endless}`,
      'end',
    ]);
    await said('the very end');
    const told = shownIn(chat.ts);
    expect(told.join('\n')).toContain(lines);
    expect(told.join('').replaceAll('\n', '')).toContain(
      endless.replaceAll('\n', ''),
    );
    expect(told.every((each) => each.trim() !== '')).toBe(true);
    expect(told.join()).not.toContain('Looking');
  });

  it('shows no part of a secret that stands where a text is cut', async () => {
    const built = await ready();
    const chat = await chatFromSlack(built);
    const secret = 'Zq7Wm2Kx9Rt4Vb6Np8Lc';
    registerSecret(secret, 'deploy key');
    await works(built, chat, [
      `${'d'.repeat(11_490)}${secret}${'e'.repeat(2_000)} the end`,
      'end',
    ]);
    await said('the end');
    const told = shownIn(chat.ts).join('');
    expect(told).toContain('deploy key redacted');
    expect(told).not.toContain(secret.slice(0, 5));
    expect(told).not.toContain(secret.slice(-5));
  });

  it('tells every turn that ended while Slack was out of reach, in order', async () => {
    const built = await ready();
    const { runId, ts, startId } = await chatFromSlack(built);
    built.close();
    await turn(runId, 'Login done');
    await row(
      runId,
      'message',
      { text: 'and the logout', clientMessageId: startId },
      'user',
    );
    await turn(runId, 'Logout done');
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
    expect((await said('only be answered')).buttons).toEqual([]);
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
      teamSlug: TEAM,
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
    const port = new SlackPort(
      new SlackApiClient(baseUrl),
      'T1',
      'UBOT',
      BOT_TOKEN,
      vi.fn(),
    );
    await expect(
      port.post({ placeId: 'D1', rootId: '1' }, { kind: 'note', text: 'x' }),
    ).rejects.toMatchObject({ passing: true, retryAfterMs: 7_000 });
  });

  it.each([
    [
      'an error of its own',
      Response.json({ ok: false, error: 'internal_error' }),
      'a problem of its own',
      'internal_error (HTTP 200)',
    ],
    [
      'a refusal',
      Response.json({ ok: false, error: 'app_not_supported' }),
      'refused: app_not_supported',
      'app_not_supported (HTTP 200)',
    ],
    [
      'no answer of the kind that is asked for',
      Response.json({
        ok: true,
        api_access_tokens: { bot_access_token: BOT_TOKEN },
      }),
      'an answer Geniro does not understand',
      'unexpected_answer (not as expected: api_access_tokens.app_level_token)',
    ],
    [
      'a page of a broken server',
      new Response('<html>', { status: 503 }),
      'a problem of its own',
      'service_unavailable (HTTP 503)',
    ],
    ['nothing at all', null, 'Slack did not answer', 'unreachable'],
  ])(
    'says and writes down what Slack did when it gives %s, with nothing secret in the log',
    async (_what, answered, words, logged) => {
      const warned = vi.spyOn(Logger.prototype, 'warn');
      const asked = vi.spyOn(globalThis, 'fetch');
      if (answered === null) {
        asked.mockRejectedValueOnce(new TypeError('fetch failed'));
      } else {
        asked.mockResolvedValueOnce(answered);
      }
      try {
        await expect(
          new SlackApiClient(baseUrl).installApp('company-key', 'A1'),
        ).rejects.toThrow(words);
        expect(warned.mock.calls).toEqual([
          [`Slack apps.managedInstall: ${logged}`],
        ]);
      } finally {
        asked.mockRestore();
        warned.mockRestore();
      }
    },
  );

  it('answers all the same while Slack lets it read no thread, and in one place while another has to wait', async () => {
    const port = new SlackPort(
      new SlackApiClient(baseUrl),
      'T1',
      'UBOT',
      BOT_TOKEN,
      vi.fn(),
    );
    const note = { kind: 'note', text: 'x' } as const;
    const here = { placeId: 'C1', rootId: '1' };
    const there = { placeId: 'D1', rootId: '1' };
    slack.mishaps.set('conversations.replies', 'busy');
    const read = () => port.remarks(here, { after: null, before: '2' });
    await expect(read()).rejects.toMatchObject({ retryAfterMs: 7_000 });
    await port.post(here, note);

    slack.mishaps.set('chat.postMessage', 'busy');
    await expect(port.post(here, note)).rejects.toThrow();
    await port.post(there, note);
    const asked = new Map(slack.asked);
    await expect(read()).rejects.toMatchObject({ passing: true });
    await expect(port.post(here, note)).rejects.toMatchObject({
      passing: true,
    });
    expect(slack.asked).toEqual(asked);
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
