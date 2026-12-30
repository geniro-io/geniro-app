import { describe, expect, it, vi } from 'vitest';

import {
  COMPANY_CLIENT_ID,
  COMPANY_SECRETS,
} from '../__tests__/fake-slack-company';
import {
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

/** Slack still lets the company app control the connected bot. */
async function controlled(): Promise<Daemon> {
  slack.refusals.set('apps.disconnectManager', 'ratelimited');
  const built = await joined();
  expect((await view(built)).bot?.control).toBe('held');
  slack.refusals.clear();
  return built;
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

    await orm.em
      .fork()
      .nativeUpdate(
        SlackCompanyBot,
        {},
        { keySince: new Date(Date.now() - 16 * 60_000) },
      );
    built.company.onApplicationBootstrap();
    await vi.waitFor(() => expect(keysLeft()).toEqual(NONE));
    expect(slack.company.made[0]!.deleted).toBe(true);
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

  it.each(['finishing', 'unrevoked'] as const)(
    'is not made while Slack’s own tool is %s',
    async (phase) => {
      const built = daemon();
      vi.spyOn(built.setup, 'current').mockReturnValue({
        phase,
        command: null,
        created: true,
        problem: null,
        appUrl: null,
      });
      await expect(built.company.join(COMPANY_CLIENT_ID, NAME)).rejects.toThrow(
        'not finished yet',
      );
      expect(await view(built)).toMatchObject({ task: null, bot: null });
    },
  );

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

  it('starts nothing while Slack is connected another way', async () => {
    const built = daemon();
    await built.connection.connect(TOKENS);
    await expect(built.company.join(COMPANY_CLIENT_ID, NAME)).rejects.toThrow(
      'connected already',
    );
  });
});

describe('a company app that did not let go of the bot yet', () => {
  it('is said, and let go at the next launch, its key given back then', async () => {
    const built = await controlled();
    expect(keysLeft()).toEqual({ inSlack: 2, inKeychain: 1 });
    const again = await restarted(built);
    again.company.onApplicationBootstrap();
    await vi.waitFor(async () => {
      expect((await view(again)).bot?.control).toBe('given');
      expect(keysLeft()).toEqual(NONE);
    });
    expect(slack.company.made[0]!.controlled).toBe(false);
  });

  it('is let go at a press, without asking the person again', async () => {
    const built = await controlled();
    await built.company.release();
    await until(built, null);
    expect((await view(built)).bot?.control).toBe('given');
    expect(keysLeft()).toEqual(NONE);
  });

  it('asks for Allow once more when the kept key works no more', async () => {
    const built = await controlled();
    slack.company.keys.clear();
    await built.company.release();
    await until(built, 'failed');
    expect((await view(built)).bot?.control).toBe('stuck');
    await built.company.release();
    await press(built);
    await until(built, null);
    expect((await view(built)).bot?.control).toBe('given');
    expect(keysLeft()).toEqual(NONE);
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
    await built.company.cancel();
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

  it('is not called left behind after Disconnect', async () => {
    const built = await deletedInSlack();
    await built.company.disconnect();
    expect(await view(built)).toMatchObject({ bot: null, left: [] });
    expect(await bots()).toEqual([]);
  });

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
    expect(await bots()).toEqual([]);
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
    const disconnected = built.company.disconnect();
    install.release();
    await disconnected;
    await quiet();
    expect((await built.connection.status()).state).toBe('none');
    expect(keychain.items.size).toBe(0);
    expect(keysLeft()).toEqual(NONE);
    expect((await view(built)).left).toEqual([
      expect.objectContaining({ name: '@geniro_anna' }),
    ]);
    expect(await bots()).toEqual([
      expect.objectContaining({ appId: deleted ? 'A2' : 'A1' }),
    ]);
  },
);

it('deletes at the next launch a bot Geniro was stopped in the middle of making', async () => {
  const built = daemon();
  const install = diesAfter(built.api, 'installApp');
  await built.company.join(COMPANY_CLIENT_ID, NAME);
  await press(built);
  await install.reached();
  built.close();
  const again = daemon();
  again.company.onApplicationBootstrap();
  await vi.waitFor(async () => {
    expect(await bots()).toEqual([]);
    expect(keysLeft()).toEqual(NONE);
  });
  expect(slack.company.made[0]!.deleted).toBe(true);
});
