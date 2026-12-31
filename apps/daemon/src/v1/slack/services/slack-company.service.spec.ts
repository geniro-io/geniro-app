import { describe, expect, it, vi } from 'vitest';

import {
  COMPANY_CLIENT_ID,
  COMPANY_SECRETS,
} from '../__tests__/fake-slack-company';
import {
  baseUrl,
  connected,
  type Daemon,
  daemon,
  DAEMON_PORT,
  diesAfter,
  freshWorld,
  held,
  keychain,
  orm,
  OTHER_TOKENS,
  OWNER,
  quiet,
  restarted,
  slack,
  STRANGER,
  TOKENS,
} from '../__tests__/slack-world';
import { SlackCompanyDao } from '../dao/slack-company.dao';
import { SlackCompanyBot } from '../entity/slack-company-bot.entity';
import type { SlackCompanyTask, SlackCompanyView } from '../slack.types';
import { SlackApiError } from './slack-api.client';

freshWorld();

const NAME = 'Geniro Anna';
const DAY_MS = 24 * 60 * 60_000;

const view = async (built: Daemon): Promise<SlackCompanyView> =>
  (await built.status.read()).company;
const task = async (built: Daemon): Promise<SlackCompanyTask | null> =>
  (await view(built)).task;
const bots = (): Promise<SlackCompanyBot[]> =>
  orm.em.fork().find(SlackCompanyBot, {});

/** The person presses Allow, or Cancel, on the page that is open in their browser. */
async function press(
  built: Daemon,
  pressed: 'allow' | 'cancel' = 'allow',
): Promise<{ ok: boolean }> {
  const { authorizeUrl } = (await task(built))!;
  const back = new URL(slack.company.allow(authorizeUrl!, pressed));
  return built.company.complete(Object.fromEntries(back.searchParams));
}

function until(
  built: Daemon,
  phase: SlackCompanyTask['phase'] | null,
): Promise<void> {
  return vi.waitFor(async () => {
    expect((await task(built))?.phase ?? null).toBe(phase);
  });
}

async function joined(built = daemon()): Promise<Daemon> {
  await built.company.join(COMPANY_CLIENT_ID, NAME);
  await press(built);
  await connected(built);
  await until(built, null);
  return built;
}

/** A bot that waits for the admin of the workspace. */
async function waiting(): Promise<Daemon> {
  slack.refusals.set('apps.managedInstall', 'app_approval_request_pending');
  const built = daemon();
  await built.company.join(COMPANY_CLIENT_ID, NAME);
  await press(built);
  await until(built, 'approval');
  return built;
}

/** The bot is installed, and Slack did not say that the company app let go of it. */
async function heldBack(
  refusal = 'ratelimited',
  built = daemon(),
): Promise<Daemon> {
  slack.refusals.set('apps.disconnectManager', refusal);
  await built.company.join(COMPANY_CLIENT_ID, NAME);
  await press(built);
  await until(built, 'control');
  return built;
}

/** The connected bot lost its access, was installed again and is held back since. */
async function heldBackAgain(): Promise<Daemon> {
  const built = await joined();
  await accessEnds(built);
  return heldBack('ratelimited', built);
}

/** Slack refuses the bot's tokens the next time the connection is opened. */
async function accessEnds(built: Daemon): Promise<void> {
  slack.tokensEnded = () => true;
  slack.dropConnections();
  await vi.waitFor(async () => {
    expect(await built.status.read()).toMatchObject({
      state: 'failed',
      accessEnded: true,
    });
  });
  slack.tokensEnded = () => false;
}

/** The connected bot was deleted in Slack, and Geniro noticed. */
async function deletedInSlack(): Promise<Daemon> {
  const built = await joined();
  slack.company.made[0]!.deleted = true;
  await accessEnds(built);
  return built;
}

/** Everything about the bots began that long ago. */
async function aged(ms: number): Promise<void> {
  const then = new Date(Date.now() - ms);
  await orm.em
    .fork()
    .nativeUpdate(
      SlackCompanyBot,
      { keySince: { $ne: null } },
      { keySince: then, unfinishedSince: then },
    );
}

/** What the next launch does by itself is done. */
async function relaunched(built: Daemon): Promise<Daemon> {
  slack.refusals.clear();
  built.close();
  const again = daemon();
  again.company.onApplicationBootstrap();
  await vi.waitFor(() => expect(keysLeft()).toEqual(NONE));
  return again;
}

const keysLeft = (): { inSlack: number; inKeychain: number } => ({
  inSlack: slack.company.keys.size + slack.company.refreshes.size,
  inKeychain: [...keychain.items.values()].filter((value) =>
    Buffer.from(value, 'base64').toString().includes('company-key'),
  ).length,
});
const NONE = { inSlack: 0, inKeychain: 0 };

describe('a bot through the company’s app', () => {
  it('is made, installed and connected for the person who pressed Allow, and the company app and its key are out of it', async () => {
    const built = await joined();
    const status = await built.status.read();
    expect(status).toMatchObject({
      state: 'connected',
      botName: 'geniro_anna',
      owner: { userId: OWNER },
      code: null,
      company: { bot: { name: NAME, control: 'given' }, left: [], task: null },
    });
    expect(slack.company.manifests).toEqual([
      expect.objectContaining({
        display_information: expect.objectContaining({ name: NAME }),
        settings: expect.objectContaining({ socket_mode_enabled: true }),
      }),
    ]);
    expect(slack.company.made).toEqual([
      expect.objectContaining({ controlled: false, deleted: false }),
    ]);
    expect(slack.company.did.at(-1)).toBe('auth.revoke');
    expect(keysLeft()).toEqual(NONE);
  });

  it('asks for the three permissions with PKCE and a return to this Mac, and takes a return only once and only its own', async () => {
    const built = daemon();
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    const { authorizeUrl } = (await task(built))!;
    const asked = new URL(authorizeUrl!).searchParams;
    expect(asked.get('user_scope')).toBe(
      'app_configurations:read,app_configurations:write,managed_apps:install',
    );
    expect(asked.get('code_challenge_method')).toBe('S256');
    expect(asked.get('redirect_uri')).toBe(
      `http://localhost:${DAEMON_PORT}/v1/slack/oauth/callback`,
    );

    const back = Object.fromEntries(
      new URL(slack.company.allow(authorizeUrl!)).searchParams,
    );
    const foreign = { ...back, state: 'x'.repeat(back.state!.length) };
    expect((await built.company.complete(foreign)).ok).toBe(false);
    expect((await built.company.complete({ code: back.code })).ok).toBe(false);
    expect(slack.company.keys.size).toBe(0);
    expect((await built.company.complete(back)).ok).toBe(true);
    expect((await built.company.complete(back)).ok).toBe(false);
    await connected(built);
    expect(slack.company.made).toHaveLength(1);
  });

  it('keeps the new app’s own secrets nowhere', async () => {
    const built = await joined();
    const kept = [
      JSON.stringify(await built.status.read()),
      JSON.stringify(await bots()),
      ...[...keychain.items.values()].map((value) =>
        Buffer.from(value, 'base64').toString(),
      ),
    ].join('\n');
    for (const secret of [...COMPANY_SECRETS, 'company-key', 'refresh']) {
      expect(kept).not.toContain(secret);
    }
  });

  it('makes nothing after Cancel in Slack, and goes on with the next press', async () => {
    const built = daemon();
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    expect((await press(built, 'cancel')).ok).toBe(false);
    expect(await task(built)).toMatchObject({
      phase: 'failed',
      step: null,
      problem: 'You pressed Cancel in Slack. Nothing was made',
    });
    expect(slack.company.made).toEqual([]);
    await joined(built);
  });

  it('is deleted again when the workspace has no room for it', async () => {
    slack.refusals.set('apps.managedInstall', 'service_limits_exceeded');
    const built = daemon();
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await until(built, 'failed');
    expect(await task(built)).toMatchObject({
      step: 1,
      problem: expect.stringContaining('already has 10 apps'),
    });
    expect(slack.company.made[0]!.deleted).toBe(true);
    expect(await bots()).toEqual([]);
    expect(keysLeft()).toEqual(NONE);
    expect((await built.connection.status()).state).toBe('none');
  });

  it('is named as left behind when it is made and cannot be connected', async () => {
    slack.strangers = 1;
    const built = daemon();
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await until(built, 'failed');
    const { task: failed, left } = await view(built);
    expect(failed?.problem).toContain('The bot is made, but not connected');
    expect(failed?.botId).toBe(left[0]!.id);
    expect(left).toEqual([expect.objectContaining({ name: '@geniro_anna' })]);
    expect(keysLeft()).toEqual(NONE);
  });

  it('is gone on with, not made twice, when it could not be connected or Slack did not answer', async () => {
    slack.strangers = 1;
    const built = daemon();
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await until(built, 'failed');
    slack.strangers = 0;
    await joined(built);
    expect(slack.company.made).toHaveLength(1);
    await built.company.disconnect();

    slack.refusals.set('apps.managedInstall', 'ratelimited');
    await built.company.join(COMPANY_CLIENT_ID, 'Second');
    await press(built);
    await until(built, 'failed');
    slack.refusals.clear();
    await built.company.join(COMPANY_CLIENT_ID, 'Second');
    await connected(built);
    await until(built, null);
    expect(slack.company.made).toEqual([
      expect.objectContaining({ name: NAME, deleted: false }),
      expect.objectContaining({ name: 'Second', deleted: false }),
    ]);
    expect(keysLeft()).toEqual(NONE);
  });

  it('waits a quarter of an hour for the next press when Slack did not answer, and is deleted then', async () => {
    slack.refusals.set('apps.managedInstall', 'internal_error');
    const built = daemon();
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await until(built, 'failed');
    const looked = vi.spyOn(SlackCompanyDao.prototype, 'botsOf');
    built.company.onApplicationBootstrap();
    await vi.waitFor(() => expect(looked).toHaveBeenCalled());
    looked.mockRestore();
    await quiet();
    expect(slack.company.did).not.toContain('apps.manifest.delete');

    await aged(16 * 60_000);
    built.company.onApplicationBootstrap();
    await vi.waitFor(() => expect(keysLeft()).toEqual(NONE));
    expect(slack.company.made[0]!.deleted).toBe(true);
  });

  it('is gone on with after a restart, whatever Slack made of the install', async () => {
    slack.refusals.set('apps.managedInstall', 'internal_error');
    const built = daemon();
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await until(built, 'failed');
    built.close();
    slack.refusals.clear();
    const again = daemon();
    again.company.onApplicationBootstrap();
    await quiet();
    await again.company.join(COMPANY_CLIENT_ID, NAME);
    await connected(again);
    await until(again, null);
    expect(slack.company.made).toEqual([
      expect.objectContaining({ deleted: false, controlled: false }),
    ]);
  });

  it('is never deleted once it was installed, though Slack did not say yet who it is', async () => {
    slack.refusals.set('auth.test', 'internal_error');
    const built = daemon();
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await until(built, 'failed');
    slack.refusals.clear();
    slack.refusals.set('apps.managedInstall', 'restricted_action');
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await until(built, 'failed');
    expect(slack.company.did).not.toContain('apps.manifest.delete');
    slack.refusals.clear();
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await connected(built);
    expect(slack.company.made).toHaveLength(1);
  });

  it('is not made from a page left open once another way to connect began', async () => {
    const built = daemon();
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    const { authorizeUrl } = (await task(built))!;
    built.company.giveWay();
    const back = new URL(slack.company.allow(authorizeUrl!)).searchParams;
    expect((await built.company.complete(Object.fromEntries(back))).ok).toBe(
      false,
    );
    expect(slack.company.made).toEqual([]);
  });

  it('is not made while Slack’s own tool may be signed in', async () => {
    const built = daemon();
    vi.spyOn(built.cli, 'holdsSignIn').mockReturnValue(true);
    await expect(built.company.join(COMPANY_CLIENT_ID, NAME)).rejects.toThrow(
      'still be signed in',
    );
    expect(await view(built)).toMatchObject({ task: null, bot: null });
  });

  it.each([
    ['approved', waiting, (built: Daemon) => built.company.check()],
    [
      'connected again',
      async () => {
        const built = await joined();
        await accessEnds(built);
        return built;
      },
      (built: Daemon) => built.company.join(COMPANY_CLIENT_ID, NAME),
    ],
  ])(
    'is not connected when it is %s while Slack’s own tool may be signed in, only after',
    async (_how, before, again) => {
      const built = await before();
      slack.refusals.clear();
      const signedIn = vi.spyOn(built.cli, 'holdsSignIn').mockReturnValue(true);
      await expect(again(built)).rejects.toThrow('still be signed in');
      expect(slack.openConnections()).toBe(0);
      signedIn.mockReturnValue(false);
      await again(built);
      if ((await task(built))?.phase === 'allow') {
        await press(built);
      }
      await connected(built);
    },
  );

  it('is not connected when Slack’s own tool was signed in while it was made', async () => {
    const built = daemon();
    const identity = held(built.api, 'identity', true);
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await identity.reached();
    const signedIn = vi.spyOn(built.cli, 'holdsSignIn').mockReturnValue(true);
    identity.release();
    await until(built, 'failed');
    expect((await built.connection.status()).state).toBe('none');
    expect(slack.openConnections()).toBe(0);

    signedIn.mockReturnValue(false);
    await joined(built);
    expect(slack.company.made).toHaveLength(1);
  });

  it('does not take the place of an app that was connected while it was made', async () => {
    const built = daemon();
    const install = held(built.api, 'installApp', true);
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await install.reached();
    await built.connection.connect(OTHER_TOKENS);
    const { botUserId } = await built.connection.status();
    install.release();
    await until(built, 'failed');
    expect((await task(built))?.problem).toContain('another way meanwhile');
    expect((await built.connection.status()).botUserId).toBe(botUserId);
  });

  it.each(['0123456789abcdef0123456789abcdef', 'geniro://slack/1.2', ''])(
    'takes no company app by %o, and does not repeat what it was given',
    async (clientId) => {
      const built = daemon();
      const words = await built.company.setApp(clientId).then(() => '', String);
      expect(words).toContain('two numbers with a dot');
      if (clientId !== '') {
        expect(words).not.toContain(clientId);
      }
      await expect(built.company.join(clientId, NAME)).rejects.toThrow(
        'two numbers with a dot',
      );
      expect((await view(built)).clientId).toBeNull();
    },
  );

  it('is not made when tokens that were being checked connect first', async () => {
    const built = daemon();
    const checking = held(built.api, 'identity', true);
    const pasted = built.connection.connect(OTHER_TOKENS);
    await checking.reached();
    const refused = expect(
      built.company.join(COMPANY_CLIENT_ID, NAME),
    ).rejects.toThrow('connected already');
    checking.release();
    await pasted;
    await refused;
    expect(slack.company.made).toEqual([]);
  });

  it('gives way to an app connected at the last moment', async () => {
    const built = daemon();
    const { connect } = built.connection;
    let pasted: Promise<unknown> | undefined;
    vi.spyOn(built.connection, 'connect').mockImplementationOnce((...asked) => {
      pasted = connect.call(built.connection, OTHER_TOKENS);
      return connect.apply(built.connection, asked);
    });
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await until(built, 'failed');
    await pasted;
    const status = await built.status.read();
    expect(status.botUserId).toBe('UBOT2');
    expect(status.company.task?.problem).toContain('another way meanwhile');
    expect(status.company.left).toHaveLength(1);
  });

  it('starts nothing while Slack is connected another way', async () => {
    const built = daemon();
    await built.connection.connect(TOKENS);
    await expect(built.company.join(COMPANY_CLIENT_ID, NAME)).rejects.toThrow(
      'connected already',
    );
  });
});

describe('a company app that did not let go of the bot yet', () => {
  it('keeps the bot from being connected, and its tokens from being used at all', async () => {
    const built = await heldBack();
    expect(await built.status.read()).toMatchObject({
      state: 'none',
      company: {
        bot: null,
        left: [],
        task: {
          phase: 'control',
          step: 2,
          problem: expect.stringContaining('asked to wait'),
        },
      },
    });
    expect(slack.asked.has('auth.test')).toBe(false);
    expect(slack.asked.has('apps.connections.open')).toBe(false);
    expect(keysLeft()).toEqual({ inSlack: 2, inKeychain: 1 });
  });

  it('is asked again at the next launch, and the bot is connected once Slack confirms it', async () => {
    const built = await heldBack();
    built.close();
    const again = daemon();
    again.company.onApplicationBootstrap();
    await vi.waitFor(() =>
      expect(
        slack.company.did.filter((did) => did === 'apps.disconnectManager'),
      ).toHaveLength(2),
    );
    await until(again, 'control');
    expect(slack.connections).toBe(0);

    slack.refusals.clear();
    again.company.onApplicationBootstrap();
    await connected(again);
    await until(again, null);
    expect(await again.status.read()).toMatchObject({
      owner: { userId: OWNER },
      company: { bot: { control: 'given' }, left: [] },
    });
    expect(slack.company.made).toEqual([
      expect.objectContaining({ controlled: false, deleted: false }),
    ]);
    expect(keysLeft()).toEqual(NONE);
  });

  it('is asked at a press, without another install or another Allow', async () => {
    const built = await heldBack();
    slack.refusals.clear();
    await built.company.release();
    await connected(built);
    await until(built, null);
    expect(
      slack.company.did.filter((did) => did === 'apps.managedInstall'),
    ).toHaveLength(1);
    expect(keysLeft()).toEqual(NONE);
  });

  it('asks for Allow once more when the kept key works no more', async () => {
    const built = await heldBack();
    slack.refusals.clear();
    slack.company.keys.clear();
    await built.company.release();
    await vi.waitFor(async () => {
      expect(await task(built)).toMatchObject({
        phase: 'control',
        problem: expect.stringMatching(/then Allow in Slack$/),
      });
    });
    expect(slack.connections).toBe(0);
    await built.company.release();
    await press(built);
    await connected(built);
    expect(keysLeft()).toEqual(NONE);
  });

  it.each(['app_not_found', 'invalid_app_id', 'internal_error'])(
    'is not taken to have let go when Slack answers %s, and the bot can be deleted instead',
    async (refusal) => {
      const built = await heldBack(refusal);
      expect(slack.connections).toBe(0);
      await built.company.deleteLeft((await task(built))!.botId!);
      await vi.waitFor(async () => {
        expect(await bots()).toEqual([]);
      });
      expect(slack.company.made[0]!.deleted).toBe(true);
      expect(keysLeft()).toEqual(NONE);
      slack.refusals.clear();
      await joined(built);
    },
  );

  it.each(['app_not_managed', 'app_not_owned_by_manager_app'])(
    'has let go when Slack answers %s',
    async (refusal) => {
      slack.refusals.set('apps.disconnectManager', refusal);
      const built = await joined();
      expect((await view(built)).bot?.control).toBe('given');
    },
  );

  it('says what Slack refused, not that no app may be added', async () => {
    const built = await heldBack('restricted_action');
    expect((await task(built))?.problem).toBe(
      'Slack refused to end that. Geniro tries again by itself',
    );
    slack.refusals.set('apps.manifest.delete', 'restricted_action');
    await built.company.deleteLeft((await task(built))!.botId!);
    await until(built, 'failed');
    expect((await task(built))?.problem).toContain(
      'Slack refused to delete the bot',
    );
    slack.refusals.clear();
    built.company.onApplicationBootstrap();
    await vi.waitFor(() => expect(keysLeft()).toEqual(NONE));
    slack.refusals.set('apps.connectManager', 'restricted_action');
    await built.company.deleteLeft((await view(built)).left[0]!.id);
    await press(built);
    await until(built, 'failed');
    expect((await task(built))?.problem).toContain('let Geniro change the bot');
  });

  it('leaves the user free to go another way when Slack deletes nothing either', async () => {
    const built = await heldBack();
    slack.refusals.set('apps.manifest.delete', 'internal_error');
    await built.company.deleteLeft((await task(built))!.botId!);
    await until(built, 'failed');
    expect(await view(built)).toMatchObject({
      task: { purpose: 'delete' },
      left: [{ name: NAME, control: 'held' }],
    });
    await built.connection.connect(OTHER_TOKENS);
    slack.refusals.clear();
    built.company.connectedOtherwise();
    await vi.waitFor(() => expect(keysLeft()).toEqual(NONE));
    expect((await built.connection.status()).botUserId).toBe('UBOT2');
    expect((await view(built)).left).toEqual([
      expect.objectContaining({ control: 'given' }),
    ]);
  });

  it('gives way to an app connected meanwhile, and is still asked to let go', async () => {
    const built = await heldBack();
    await built.connection.connect(OTHER_TOKENS);
    slack.refusals.clear();
    built.company.connectedOtherwise();
    await vi.waitFor(() => expect(keysLeft()).toEqual(NONE));
    expect(slack.company.made[0]!.controlled).toBe(false);
    expect((await built.connection.status()).botUserId).toBe('UBOT2');
    expect(await view(built)).toMatchObject({
      task: null,
      left: [{ name: NAME, control: 'given' }],
    });
  });

  it('keeps the bot out by every way: its tokens pasted by hand are refused too', async () => {
    const built = await heldBack();
    await expect(built.connection.connect(TOKENS)).rejects.toThrow(
      'still controls this bot',
    );
    expect(slack.asked.has('auth.test')).toBe(false);
    expect((await built.connection.status()).state).toBe('none');
  });

  it('keeps a bot that was installed again out as well, over a restart too', async () => {
    const built = await heldBackAgain();
    expect(await built.status.read()).toMatchObject({
      state: 'failed',
      company: { bot: { control: 'held' }, task: { phase: 'control' } },
    });
    const { connections } = slack;
    built.close();
    const again = daemon();
    again.connection.onApplicationBootstrap();
    await vi.waitFor(async () => {
      expect(await again.connection.status()).toMatchObject({
        state: 'offline',
        problem: expect.stringContaining('still controls this bot'),
      });
    });
    expect(slack.connections).toBe(connections);

    slack.refusals.clear();
    await again.company.release();
    await connected(again);
    await until(again, null);
    expect((await view(again)).bot?.control).toBe('given');
    expect((await again.status.read()).owner?.userId).toBe(OWNER);
  });

  it.each([
    [
      'Geniro is stopped right after Slack did it',
      async (built: Daemon) => {
        const taken = diesAfter(built.api, 'takeControl');
        return () => taken.reached();
      },
    ],
    [
      'Slack does it and its answer is lost',
      async (built: Daemon) => {
        const { takeControl } = built.api;
        vi.spyOn(built.api, 'takeControl').mockImplementationOnce(
          async (...asked) => {
            await takeControl.apply(built.api, asked);
            throw new SlackApiError('unreachable', true);
          },
        );
        return () => until(built, 'failed');
      },
    ],
  ])(
    'opens no bot given back to the company app over a restart when %s, only once it let go',
    async (_how, interrupt) => {
      const built = await joined();
      await accessEnds(built);
      slack.refusals.set('apps.disconnectManager', 'ratelimited');
      const interrupted = await interrupt(built);
      await built.company.join(COMPANY_CLIENT_ID, NAME);
      await press(built);
      await interrupted();
      expect(slack.company.made[0]!.controlled).toBe(true);
      built.close();

      const { connections } = slack;
      const again = daemon();
      again.connection.onApplicationBootstrap();
      again.company.onApplicationBootstrap();
      await vi.waitFor(async () => {
        expect(await again.connection.status()).toMatchObject({
          state: 'offline',
          problem: expect.stringContaining('still controls this bot'),
        });
      });
      await quiet();
      expect(slack.connections).toBe(connections);

      slack.refusals.clear();
      again.company.onApplicationBootstrap();
      await connected(again);
      expect(slack.company.made[0]!.controlled).toBe(false);
    },
  );

  it.each(['no_permission', 'ratelimited'])(
    'is not blamed for a bot Slack did not give back to it: %s',
    async (refusal) => {
      const built = await joined();
      await built.company.disconnect();
      await quiet();
      vi.spyOn(built.api, 'takeControl').mockRejectedValue(
        new SlackApiError(refusal, refusal === 'ratelimited', 100_000),
      );
      await built.company.deleteLeft((await view(built)).left[0]!.id);
      await press(built);
      await until(built, 'failed');
      expect((await view(built)).left).toEqual([
        expect.objectContaining({ control: 'given' }),
      ]);
    },
  );

  it('is asked for the bot again before a deletion when it does not control it after all', async () => {
    const built = await joined();
    await built.company.disconnect();
    await quiet();
    const [bot] = await bots();
    await orm.em
      .fork()
      .nativeUpdate(SlackCompanyBot, { id: bot!.id }, { controlled: true });
    await built.company.deleteLeft(bot!.id);
    await press(built);
    await until(built, null);
    expect(slack.company.made[0]!.deleted).toBe(true);
    expect(await bots()).toEqual([]);
  });

  it('opens a standing connection again once it let go, where the bot could not be installed again', async () => {
    const built = await joined();
    await accessEnds(built);
    slack.refusals.set('apps.managedInstall', 'restricted_action');
    slack.refusals.set('apps.disconnectManager', 'ratelimited');
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await until(built, 'failed');
    built.close();
    const again = daemon();
    again.connection.onApplicationBootstrap();
    await vi.waitFor(async () => {
      expect((await again.connection.status()).state).toBe('offline');
    });
    slack.refusals.clear();
    again.company.onApplicationBootstrap();
    await connected(again);
    expect((await view(again)).bot?.control).toBe('given');
  });

  it('is told of after Disconnect, and connects nothing once it lets go then', async () => {
    const built = await heldBackAgain();
    await built.company.disconnect();
    await vi.waitFor(async () => {
      expect((await view(built)).left).toEqual([
        expect.objectContaining({
          name: '@geniro_anna',
          control: 'held',
          accessEnded: false,
        }),
      ]);
    });
    slack.refusals.clear();
    built.company.onApplicationBootstrap();
    await vi.waitFor(() => expect(keysLeft()).toEqual(NONE));
    await quiet();
    expect((await built.connection.status()).state).toBe('none');
    expect((await view(built)).left).toEqual([
      expect.objectContaining({ control: 'given' }),
    ]);
  });
});

describe('a bot an admin has to approve', () => {
  it('waits over a restart, says so when asked too early, and is connected once approved', async () => {
    const built = await waiting();
    expect(await task(built)).toMatchObject({ step: 1, problem: null });
    built.close();
    const again = daemon();
    again.company.onApplicationBootstrap();
    await again.company.check();
    await vi.waitFor(async () => {
      expect((await task(again))?.problem).toContain('not approved it yet');
    });
    slack.refusals.clear();
    await again.company.check();
    await connected(again);
    await until(again, null);
    expect(slack.company.made).toHaveLength(1);
    expect(keysLeft()).toEqual(NONE);
  });

  it('is asked about with a renewed key once the first ran out', async () => {
    slack.company.lifetime = 1;
    const built = await waiting();
    slack.company.keys.clear();
    slack.refusals.clear();
    await built.company.check();
    await connected(built);
    await until(built, null);
    expect(keysLeft()).toEqual(NONE);
  });

  it('is deleted when it is given up, or when the admin says no', async () => {
    const built = await waiting();
    await built.company.cancel((await task(built))!.botId);
    expect(await view(built)).toMatchObject({ task: null, left: [] });
    expect(slack.company.made[0]!.deleted).toBe(true);
    expect(keysLeft()).toEqual(NONE);

    await built.company.join(COMPANY_CLIENT_ID, NAME);
    slack.refusals.set('apps.managedInstall', 'app_approval_request_denied');
    await press(built);
    await until(built, 'failed');
    expect((await task(built))?.problem).toContain('turned the app down');
    expect(slack.company.made[1]!.deleted).toBe(true);
    expect(keysLeft()).toEqual(NONE);
  });

  it('is installed by hand once the admin approved it and Slack does not install it by itself', async () => {
    const built = await waiting();
    slack.refusals.set('apps.managedInstall', 'admin_approval_required');
    for (const [page, shown] of [
      ['https://evil.test/oauth', null],
      [`${new URL(baseUrl).origin}/oauth/v2/authorize?client_id=1`, true],
    ] as const) {
      slack.company.installUrl = page;
      await built.company.check();
      await vi.waitFor(async () => {
        expect(await task(built)).toMatchObject({
          phase: 'approval',
          installUrl: shown === null ? null : page,
          problem:
            shown === null ? expect.stringContaining('gives no page') : null,
        });
      });
    }
    built.close();
    const again = daemon();
    expect((await task(again))?.installUrl).toContain('/oauth/v2/authorize');
    slack.refusals.clear();
    await again.company.check();
    await connected(again);
    expect(slack.company.made).toHaveLength(1);
  });

  it('can be asked about and given up while a try to delete another bot failed', async () => {
    const built = await joined();
    await built.company.disconnect();
    await quiet();
    const old = (await view(built)).left[0]!;
    slack.refusals.set('apps.managedInstall', 'app_approval_request_pending');
    await built.company.join(COMPANY_CLIENT_ID, 'Second');
    await press(built);
    await until(built, 'approval');
    await built.company.deleteLeft(old.id);
    await press(built, 'cancel');
    const { task: failed, waiting: waits } = await view(built);
    expect(failed).toMatchObject({ purpose: 'delete', phase: 'failed' });
    expect(waits).toMatchObject({ phase: 'approval', name: 'Second' });

    await built.company.cancel(waits!.botId);
    expect(await view(built)).toMatchObject({ waiting: null });
    expect(slack.company.made.map(({ deleted }) => deleted)).toEqual([
      false,
      true,
    ]);
  });

  it('goes on waiting when Slack only did not answer', async () => {
    const built = await waiting();
    slack.refusals.set('apps.managedInstall', 'ratelimited');
    await built.company.check();
    await vi.waitFor(async () => {
      expect(await task(built)).toMatchObject({
        phase: 'approval',
        problem: expect.stringContaining('asked to wait'),
      });
    });
    expect(slack.company.made[0]!.deleted).toBe(false);
    slack.refusals.clear();
    await built.company.check();
    await connected(built);
    expect(slack.company.made).toHaveLength(1);
  });

  it('waits no more once the admin said no, also when it could not be deleted yet', async () => {
    const built = await waiting();
    slack.refusals.set('apps.managedInstall', 'app_approval_request_denied');
    slack.refusals.set('apps.manifest.delete', 'internal_error');
    await built.company.check();
    await until(built, 'failed');
    const again = await relaunched(built);
    expect(slack.company.made[0]!.deleted).toBe(true);
    expect(await view(again)).toMatchObject({ task: null, left: [] });
  });

  it('is deleted, and its key given back, after 30 days', async () => {
    const built = await waiting();
    built.close();
    await orm.em
      .fork()
      .nativeUpdate(
        SlackCompanyBot,
        {},
        { keySince: new Date(Date.now() - 31 * DAY_MS) },
      );
    const again = daemon();
    again.company.onApplicationBootstrap();
    await vi.waitFor(async () => {
      expect(await bots()).toEqual([]);
      expect(keysLeft()).toEqual(NONE);
    });
    expect(slack.company.made[0]!.deleted).toBe(true);
  });
});

describe('a bot after Disconnect', () => {
  it('is named as still in Slack, and deleted once its owner presses Allow', async () => {
    const built = await joined();
    await built.company.disconnect();
    expect(keychain.items.size).toBe(0);
    const { left } = await view(built);
    expect(left).toEqual([expect.objectContaining({ name: '@geniro_anna' })]);

    await built.company.deleteLeft(left[0]!.id);
    slack.company.person = STRANGER;
    await press(built);
    await until(built, 'failed');
    expect((await task(built))?.problem).toContain('somebody else');
    expect(slack.company.made[0]!.deleted).toBe(false);

    vi.spyOn(built.secrets, 'writeKey').mockRejectedValueOnce(
      new Error('the Keychain is busy'),
    );
    await built.company.deleteLeft(left[0]!.id);
    expect((await press(built)).ok).toBe(false);
    await until(built, 'failed');

    slack.company.person = OWNER;
    await built.company.deleteLeft(left[0]!.id);
    await press(built);
    await until(built, null);
    expect(slack.company.made[0]!.deleted).toBe(true);
    expect((await view(built)).left).toEqual([]);
    expect(keysLeft()).toEqual(NONE);
  });

  it.each(['checked', 'written to the Keychain'])(
    'is neither deleted nor given back to the company app beside its own tokens being %s, and stays connected',
    async (when) => {
      const built = await joined();
      await built.company.disconnect();
      await quiet();
      slack.refusals.set('apps.manifest.delete', 'restricted_action');
      slack.refusals.set('apps.disconnectManager', 'ratelimited');
      const checking = held(built.api, 'identity', true);
      const pasted = built.connection.connect(TOKENS);
      await checking.reached();
      await built.company.deleteLeft((await view(built)).left[0]!.id);
      const writing = held(built.secrets, 'write', true);
      if (when !== 'checked') {
        checking.release();
        await writing.reached();
      }
      await press(built);
      await quiet();
      expect(slack.company.made[0]!.controlled).toBe(false);

      checking.release();
      writing.release();
      await pasted;
      await until(built, 'failed');
      await connected(built);
      expect((await task(built))?.problem).toContain('This bot is connected');
      expect(slack.company.made[0]).toMatchObject({
        controlled: false,
        deleted: false,
      });
      expect((await view(built)).bot?.control).toBe('given');
      expect(keysLeft()).toEqual(NONE);
    },
  );

  it('is not connected by its own tokens once its deletion took hold of it', async () => {
    const built = await joined();
    await built.company.disconnect();
    await quiet();
    slack.refusals.set('apps.manifest.delete', 'restricted_action');
    slack.refusals.set('apps.disconnectManager', 'ratelimited');
    const { connections } = slack;
    const taking = held(built.api, 'takeControl');
    await built.company.deleteLeft((await view(built)).left[0]!.id);
    await press(built);
    await taking.reached();
    await expect(built.connection.connect(TOKENS)).rejects.toThrow(
      'still controls this bot',
    );
    taking.release();
    await until(built, 'failed');
    expect(slack.company.made[0]!.controlled).toBe(true);
    expect(slack.connections).toBe(connections);
  });

  it('is never deleted while it is the connected one', async () => {
    const built = await joined();
    const { bot } = await view(built);
    await expect(built.company.deleteLeft(bot!.id)).rejects.toThrow(
      'is connected',
    );
  });
});

describe('a bot whose access Slack ended', () => {
  it('is installed again as the same bot, for the same owner', async () => {
    const built = await joined();
    await accessEnds(built);
    await joined(built);
    expect(slack.company.made).toHaveLength(1);
    expect(slack.company.made[0]!.controlled).toBe(false);
    expect((await built.status.read()).owner?.userId).toBe(OWNER);
  });

  it('is made anew under its name when somebody deleted it', async () => {
    const built = await deletedInSlack();
    await built.company.join(COMPANY_CLIENT_ID, 'Another name');
    await press(built);
    await connected(built);
    await until(built, null);
    expect(slack.company.made.map(({ name }) => name)).toEqual([NAME, NAME]);
    expect(await view(built)).toMatchObject({
      bot: { control: 'given' },
      left: [],
    });
  });

  it.each([
    ['still stands in Slack', false],
    ['is gone from Slack', true],
  ])(
    'stays on the list after Disconnect as one that may be gone, and leaves it once deleted: it %s',
    async (_how, gone) => {
      const built = await (gone ? deletedInSlack() : joined());
      if (!gone) {
        await accessEnds(built);
      }
      await built.company.disconnect();
      await quiet();
      const { left } = await view(built);
      expect(left).toEqual([
        expect.objectContaining({ name: '@geniro_anna', accessEnded: true }),
      ]);
      await built.company.deleteLeft(left[0]!.id);
      await press(built);
      await until(built, null);
      expect(slack.company.made[0]!.deleted).toBe(true);
      expect(await bots()).toEqual([]);
    },
  );

  it('stays the connected one while the one made in its place is refused or not connected yet', async () => {
    const built = await deletedInSlack();
    slack.refusals.set('apps.managedInstall', 'service_limits_exceeded');
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await until(built, 'failed');
    expect(slack.company.made[1]!.deleted).toBe(true);
    expect(await view(built)).toMatchObject({ bot: { name: NAME }, left: [] });
    slack.refusals.clear();

    slack.strangers = 1;
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await until(built, 'failed');
    expect((await view(built)).bot).toMatchObject({ name: NAME });
    slack.strangers = 0;
    await joined(built);
    expect(slack.company.made).toHaveLength(3);
    expect(slack.company.made[2]).toMatchObject({
      controlled: false,
      deleted: false,
    });
  });

  it('is made anew once more when the one in its place was deleted too', async () => {
    const built = await deletedInSlack();
    slack.strangers = 1;
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await until(built, 'failed');
    slack.strangers = 0;
    slack.company.made[1]!.deleted = true;
    await joined(built);
    expect(slack.company.made).toHaveLength(3);
    expect(await view(built)).toMatchObject({ bot: { name: NAME }, left: [] });
  });

  it('leaves no app behind that an admin has yet to approve in its place', async () => {
    const built = await deletedInSlack();
    slack.refusals.set('apps.managedInstall', 'app_approval_request_pending');
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await until(built, 'approval');
    await built.company.disconnect();
    await vi.waitFor(async () => {
      expect(await bots()).toEqual([]);
      expect(keysLeft()).toEqual(NONE);
    });
    expect(slack.company.made[1]!.deleted).toBe(true);
  });
});

describe('a key Slack did not take back', () => {
  it('is kept, said, and given back at the next launch, both halves of it', async () => {
    slack.refusals.set('auth.revoke', 'internal_error');
    const built = await joined();
    expect((await view(built)).bot?.control).toBe('returning');
    expect(keysLeft()).toEqual({ inSlack: 2, inKeychain: 1 });
    slack.refusals.clear();
    const again = await restarted(built);
    again.company.onApplicationBootstrap();
    await vi.waitFor(async () => {
      expect((await view(again)).bot?.control).toBe('given');
      expect(keysLeft()).toEqual(NONE);
    });
  });

  it('is not forgotten at Disconnect while the Keychain does not answer', async () => {
    slack.refusals.set('auth.revoke', 'internal_error');
    const built = await joined();
    await accessEnds(built);
    vi.spyOn(built.secrets, 'readKey').mockRejectedValue(
      new Error('the Keychain is busy'),
    );
    await built.company.disconnect();
    await quiet();
    expect(keysLeft()).toEqual({ inSlack: 2, inKeychain: 1 });
    await relaunched(built);
    expect(await bots()).toEqual([
      expect.objectContaining({ keyUnconfirmed: false, accessEnded: true }),
    ]);
  });

  it.each([
    ['says that it ended nothing', () => (slack.company.revokes = false)],
    [
      'does not accept it from this address',
      () => slack.refusals.set('auth.revoke', 'invalid_auth'),
    ],
  ])('is not called given back when Slack %s', async (_how, refuse) => {
    refuse();
    const built = await joined();
    expect((await view(built)).bot?.control).toBe('returning');
    expect(keysLeft()).toEqual({ inSlack: 2, inKeychain: 1 });
    slack.company.revokes = true;
    await relaunched(built);
    const [bot] = await bots();
    expect(bot).toMatchObject({ keySince: null, keyUnconfirmed: false });
  });

  it('is told of until the user saw to it, once Geniro lets it go unconfirmed after 30 days', async () => {
    slack.refusals.set('auth.revoke', 'invalid_auth');
    const built = await joined();
    built.close();
    await aged(31 * DAY_MS);
    const again = daemon();
    vi.spyOn(again.secrets, 'readKey').mockRejectedValue(
      new Error('the Keychain is busy'),
    );
    again.company.onApplicationBootstrap();
    await vi.waitFor(async () => {
      expect((await view(again)).owed).toEqual([
        { id: expect.any(String), name: '@geniro_anna', unconfirmed: true },
      ]);
    });
    expect(keysLeft().inKeychain).toBe(0);
    await again.company.seenTo((await view(again)).owed[0]!.id);
    expect((await view(again)).owed).toEqual([]);
  });

  it.each([
    ['at the next launch', 0],
    ['on its thirtieth day', 31 * DAY_MS],
  ])(
    'is given back as it is %s, never traded for a new one first',
    async (_when, age) => {
      slack.company.lifetime = 1;
      slack.refusals.set('auth.revoke', 'internal_error');
      const built = await joined();
      built.close();
      await aged(age);
      const again = daemon();
      const renewed = vi.spyOn(again.api, 'renewKey');
      const asked = slack.asked.get('auth.revoke')!;
      again.company.onApplicationBootstrap();
      await vi.waitFor(() =>
        expect(slack.asked.get('auth.revoke')).toBe(asked + 2),
      );
      await quiet();
      await again.company.release();
      await vi.waitFor(async () =>
        expect((await task(again))?.phase).not.toBe('working'),
      );
      expect(renewed).not.toHaveBeenCalled();
      if (age === 0) {
        slack.refusals.clear();
        await again.company.release();
        await vi.waitFor(() => expect(keysLeft()).toEqual(NONE));
        expect(renewed).not.toHaveBeenCalled();
      }
    },
  );

  it('makes nothing with a key past its 30 days, though the admin approved by then', async () => {
    const built = await waiting();
    slack.refusals.clear();
    await aged(31 * DAY_MS);
    await built.company.check();
    expect(slack.company.made[0]!.deleted).toBe(true);
    expect(await task(built)).toMatchObject({ phase: 'allow' });
    expect(keysLeft()).toEqual(NONE);
  });

  it.each([
    ['taken back at once', false],
    ['told of when Slack did not take it back either', true],
  ])('is %s when the Keychain takes no renewed one', async (_how, refused) => {
    slack.company.lifetime = 1;
    const built = await waiting();
    slack.company.keys.clear();
    if (refused) {
      slack.refusals.set('auth.revoke', 'invalid_auth');
    }
    vi.spyOn(built.secrets, 'writeKey').mockRejectedValueOnce(
      new Error('the Keychain is busy'),
    );
    await expect(built.company.check()).rejects.toThrow('busy');
    expect(keysLeft()).toEqual({ inSlack: refused ? 2 : 0, inKeychain: 0 });
    expect((await view(built)).owed).toHaveLength(refused ? 1 : 0);
  });

  it('is told of when the first one could be neither kept nor given back', async () => {
    slack.refusals.set('auth.revoke', 'invalid_auth');
    const built = daemon();
    vi.spyOn(built.secrets, 'writeKey').mockRejectedValueOnce(
      new Error('the Keychain is busy'),
    );
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await until(built, 'failed');
    expect((await view(built)).owed).toEqual([
      expect.objectContaining({ name: NAME, unconfirmed: true }),
    ]);
    expect(slack.company.made).toEqual([]);
  });

  it('is not forgotten with the bot it was used to delete', async () => {
    const built = await joined();
    await built.company.disconnect();
    const [bot] = (await view(built)).left;
    slack.refusals.set('auth.revoke', 'internal_error');
    await built.company.deleteLeft(bot!.id);
    await press(built);
    await until(built, null);
    expect((await view(built)).left).toEqual([]);
    expect(keysLeft().inKeychain).toBe(1);
    expect((await view(built)).owed).toEqual([
      expect.objectContaining({ unconfirmed: false }),
    ]);
    slack.refusals.clear();
    built.close();
    daemon().company.onApplicationBootstrap();
    await vi.waitFor(async () => {
      expect(keysLeft()).toEqual(NONE);
      expect(await bots()).toEqual([]);
    });
  });
});

it.each([
  ['installed again', false],
  ['made anew', true],
])(
  'connects no bot that was %s after Disconnect, and names it',
  async (_how, deleted) => {
    const built = await (deleted ? deletedInSlack() : joined());
    if (!deleted) {
      await accessEnds(built);
    }
    const install = held(built.api, 'installApp', true);
    await built.company.join(COMPANY_CLIENT_ID, NAME);
    await press(built);
    await install.reached();
    await built.company.disconnect();
    expect((await built.connection.status()).state).toBe('none');
    install.release();
    await vi.waitFor(async () => {
      expect((await bots())[0]).toMatchObject({ unfinishedSince: null });
      expect(keysLeft()).toEqual(NONE);
    });
    await quiet();
    expect((await built.connection.status()).state).toBe('none');
    expect(keychain.items.size).toBe(0);
    expect((await view(built)).left).toEqual([
      expect.objectContaining({ name: '@geniro_anna', accessEnded: false }),
    ]);
    expect(await bots()).toEqual([
      expect.objectContaining({ appId: deleted ? 'A2' : 'A1' }),
    ]);
  },
);

it('changes nothing in Slack with an Allow that arrives after Disconnect', async () => {
  const built = await deletedInSlack();
  const exchange = held(built.api, 'signIn', true);
  await built.company.join(COMPANY_CLIENT_ID, NAME);
  const pressed = press(built);
  await exchange.reached();
  const { length } = slack.company.did;
  await built.company.disconnect();
  exchange.release();
  expect((await pressed).ok).toBe(false);
  expect(slack.company.did.slice(length)).toEqual([
    'auth.revoke',
    'auth.revoke',
  ]);
  expect(keysLeft()).toEqual(NONE);
});

it('deletes a bot Geniro was stopped in the middle of making, once nobody went on with it', async () => {
  const built = daemon();
  const install = diesAfter(built.api, 'installApp');
  await built.company.join(COMPANY_CLIENT_ID, NAME);
  await press(built);
  await install.reached();
  built.close();
  await aged(16 * 60_000);
  const again = daemon();
  again.company.onApplicationBootstrap();
  await vi.waitFor(async () => {
    expect(await bots()).toEqual([]);
    expect(keysLeft()).toEqual(NONE);
  });
  expect(slack.company.made[0]!.deleted).toBe(true);
});
