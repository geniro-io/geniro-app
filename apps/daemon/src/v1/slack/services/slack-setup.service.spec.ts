import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it, vi } from 'vitest';

import { APP_TOKEN, BOT_TOKEN } from '../__tests__/fake-slack';
import {
  connected,
  type Daemon,
  daemon,
  freshWorld,
  held,
  keychain,
  OTHER_TOKENS,
  OWNER,
  quiet,
  slack,
  TOKENS,
  tool,
} from '../__tests__/slack-world';
import type { SlackSetupPhase } from '../slack.types';
import { SlackApiClient } from './slack-api.client';
import { SlackCliService } from './slack-cli.service';
import { SIGN_OUT_EVERY_MS, SIGN_OUT_FOR_MS } from './slack-setup.service';

freshWorld();

const CODE = 'eXaMpLe1';

function until(built: Daemon, phase: SlackSetupPhase): Promise<void> {
  return vi.waitFor(() => {
    expect(built.setup.current()?.phase).toBe(phase);
  });
}

/** The command is on screen and waits for the code. */
async function commanded(built = daemon()): Promise<Daemon> {
  await built.setup.start();
  await until(built, 'command');
  return built;
}

/** Geniro was stopped in the middle of a setup, and Slack does not take the tool's sign-in back yet. */
function leftSignedIn(): void {
  const config = join(tool.folder, 'session', 'config');
  mkdirSync(config, { recursive: true });
  mkdirSync(join(tool.folder, 'session', 'project'));
  writeFileSync(
    join(config, 'credentials.json'),
    '{"T1":{"token":"xoxe.xoxp-1-signin"}}',
  );
  tool.goes('unrevoked');
}

/** A profile with a connection and a sign-in of the tool beside it, as an earlier version could leave one, launched. */
async function launchedBesideSignIn(): Promise<Daemon> {
  const before = daemon();
  await before.connection.connect(TOKENS);
  await connected(before);
  before.close();
  leftSignedIn();
  const built = daemon();
  built.connection.onApplicationBootstrap();
  built.setup.onApplicationBootstrap();
  return built;
}

async function waitsForSignOut(built: Daemon): Promise<void> {
  await vi.waitFor(async () => {
    expect(await built.connection.status()).toMatchObject({
      state: 'offline',
      problem: expect.stringContaining('may still be signed in') as string,
    });
  });
}

async function failedWith(words: string, built: Daemon): Promise<void> {
  await until(built, 'failed');
  expect(built.setup.current()?.problem).toContain(words);
}

const gone = (): Promise<void> =>
  vi.waitFor(() => {
    expect(existsSync(tool.folder)).toBe(false);
  });

describe('the setup through Slack’s command-line tool', () => {
  it('connects the new app for the person who signed in, and leaves nothing of the tool behind', async () => {
    const built = await commanded();
    expect(built.setup.current()?.command).toBe(
      '/slackauthticket ISQWLiZT0OtMLO3YWNTJO0',
    );
    built.setup.submit(` ${CODE}\n`);
    await connected(built);

    const status = await built.connection.status();
    expect(status.owner?.userId).toBe(OWNER);
    expect(status.code).toBeNull();
    expect([...keychain.items.values()]).toHaveLength(1);
    expect(tool.calls()).toEqual([
      'login --no-prompt',
      `login --ticket ISQWLiZT0OtMLO3YWNTJO0 --challenge ${CODE}`,
      'auth list',
      'deploy --team T1 --app deployed --hide-triggers --force',
      'logout --all',
    ]);
    await vi.waitFor(() => {
      expect(built.setup.current()).toBeNull();
    });
    await gone();
  });

  it('hands the tokens over with no file of the tool ever holding them', async () => {
    const built = await commanded();
    built.setup.submit(CODE);
    await connected(built);
    const left = readdirSync(join(tool.beside, 'left'), {
      recursive: true,
      withFileTypes: true,
    }).filter((entry) => entry.isFile());
    expect(left.map(({ name }) => name)).toEqual(
      expect.arrayContaining(['logs.txt', 'hand-over.sh', 'apps.json']),
    );
    for (const { parentPath, name } of left) {
      const content = readFileSync(join(parentPath, name), 'utf8');
      expect(content).not.toContain(APP_TOKEN);
      expect(content).not.toContain(BOT_TOKEN);
    }
  });

  it('gives the tool none of the user’s own Slack variables, and a home of its own', async () => {
    vi.stubEnv('SLACK_BOT_TOKEN', 'xoxb-another-app');
    vi.stubEnv('SLACK_APP_TOKEN', 'xapp-another-app');
    try {
      const built = await commanded();
      built.setup.submit(CODE);
      await connected(built);
      expect(tool.env()).toEqual(
        expect.arrayContaining(['app token given: .', 'bot token given: .']),
      );
      expect(tool.env()).toEqual(
        expect.arrayContaining([
          'SLACK_DISABLE_TELEMETRY=1',
          'SLACK_SKIP_UPDATE=1',
          `HOME=${join(tool.folder, 'session', 'home')}`,
        ]),
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('checks the tokens again after the sign-in was taken back, and says so when Slack ended them with it', async () => {
    slack.tokensEnded = tool.signedOut;
    const built = await commanded();
    built.setup.submit(CODE);
    await failedWith('ended the new app’s tokens', built);
    expect(built.setup.current()?.appUrl).toBe('https://api.slack.com/apps/A1');
    expect((await built.connection.status()).state).toBe('none');
    expect(keychain.items.size).toBe(0);
    await gone();
  });

  it('says that the app is made when it could not be connected', async () => {
    slack.strangers = 1;
    const built = await commanded();
    built.setup.submit(CODE);
    await failedWith('The app is made, but not connected', built);
    expect(built.setup.current()?.appUrl).toBe('https://api.slack.com/apps/A1');
  });

  it.each(['wrong1234', 'notready1'])(
    'asks for a new command after the code %s, and goes on with it',
    async (code) => {
      const built = await commanded();
      built.setup.submit(code);
      await failedWith('did not accept this code', built);
      expect(() => built.setup.submit(CODE)).toThrow('no longer open');
      await commanded(built);
      built.setup.submit(CODE);
      await connected(built);
    },
  );

  it('refuses at once what is no code, and the command stays', async () => {
    const built = await commanded();
    expect(() => built.setup.submit('/slackauthticket ISQW')).toThrow(
      'That is not the code',
    );
    expect(built.setup.current()?.phase).toBe('command');
  });

  it('names the limit of apps in the workspace', async () => {
    tool.goes('limit');
    const built = await commanded();
    built.setup.submit(CODE);
    await failedWith('already has 10 apps', built);
    expect(tool.signedOut()).toBe(true);
  });

  it('deletes the app it made when Slack refuses to install it', async () => {
    tool.goes('refused');
    const built = await commanded();
    built.setup.submit(CODE);
    await failedWith('You may not add apps', built);
    expect(tool.calls()).toContain('app delete --app A1 --force');
    expect(tool.calls().at(-1)).toBe('logout --all');
  });

  it('waits for an admin with the sign-in taken back already', async () => {
    tool.goes('approval');
    const built = await commanded();
    built.setup.submit(CODE);
    await until(built, 'approval');
    expect(built.setup.current()?.appUrl).toBe('https://api.slack.com/apps/A1');
    await vi.waitFor(() => {
      expect(tool.signedOut()).toBe(true);
    });
    await gone();
  });

  it('connects nothing until Slack says that the tool is signed out, and goes on by itself after it did', async () => {
    tool.goes('unrevoked');
    const built = await commanded();
    built.setup.submit(CODE);
    await until(built, 'unrevoked');
    expect((await built.connection.status()).state).toBe('none');
    expect(keychain.items.size).toBe(0);
    expect(slack.asked.get('auth.test')).toBeUndefined();
    expect(built.setup.current()?.appUrl).toBe('https://api.slack.com/apps/A1');
    await built.setup.start();
    expect(built.setup.current()?.phase).toBe('unrevoked');

    built.setup.retrySignOut();
    await until(built, 'finishing');
    await until(built, 'unrevoked');
    tool.goes('');
    built.setup.retrySignOut();
    await connected(built);
    expect(tool.signedOut()).toBe(true);
    expect((await built.connection.status()).owner?.userId).toBe(OWNER);
    await gone();
    expect(() => built.setup.retrySignOut()).toThrow('Nothing is left');
  });

  it('still takes the sign-in back after the setup was given up, and connects nothing then', async () => {
    tool.goes('unrevoked');
    const built = await commanded();
    built.setup.submit(CODE);
    await until(built, 'unrevoked');
    built.setup.cancel();
    expect(tool.signedOut()).toBe(false);
    expect(existsSync(tool.folder)).toBe(true);
    tool.goes('');
    built.setup.retrySignOut();
    await gone();
    expect(tool.signedOut()).toBe(true);
    expect(built.setup.current()).toBeNull();
    expect((await built.connection.status()).state).toBe('none');
  });

  it('takes no pasted tokens until Slack says that the tool is signed out, given up or not, and takes them after', async () => {
    tool.goes('unrevoked');
    const built = await commanded();
    built.setup.submit(CODE);
    await until(built, 'unrevoked');
    for (const tokens of [TOKENS, OTHER_TOKENS]) {
      await expect(built.connection.connect(tokens)).rejects.toMatchObject({
        code: 'SLACK_TOOL_SIGNED_IN',
        message: expect.stringContaining('Finish that under Make a new app'),
      });
    }
    built.setup.cancel();
    await expect(built.connection.connect(TOKENS)).rejects.toThrow(
      'still be signed in',
    );
    expect(slack.asked.get('auth.test')).toBeUndefined();
    expect(slack.asked.get('apps.connections.open')).toBeUndefined();
    expect(keychain.items.size).toBe(0);
    expect((await built.connection.status()).state).toBe('none');

    tool.goes('');
    built.setup.retrySignOut();
    await gone();
    await built.connection.connect(TOKENS);
    await connected(built);
  });

  it.each([
    ['checked', (built: Daemon) => held(built.api, 'identity', true)],
    [
      'written to the Keychain',
      (built: Daemon) => held(built.secrets, 'write', true),
    ],
  ])(
    'does not sign the tool in beside pasted tokens that are being %s, nor after they connected',
    async (_when, hold) => {
      const built = await commanded();
      const keeping = hold(built);
      const pasted = built.connection.connect(OTHER_TOKENS);
      await keeping.reached();
      built.setup.submit(CODE);
      await quiet();
      expect(tool.calls()).toEqual(['login --no-prompt']);
      keeping.release();
      await pasted;
      await failedWith('connected in another way', built);
      await connected(built);
      expect(tool.calls().join()).not.toContain('--ticket');
      expect((await built.connection.status()).botName).toBe('geniro2');
    },
  );

  it('leaves alone an app the user connected by hand before the tool was signed in', async () => {
    const built = await commanded();
    const { login } = SlackCliService.prototype;
    const signingIn = vi
      .spyOn(SlackCliService.prototype, 'login')
      .mockImplementationOnce(async function (this: SlackCliService, ...args) {
        await built.connection.connect(OTHER_TOKENS);
        return login.apply(this, args);
      });
    try {
      built.setup.submit(CODE);
      await failedWith('connected in another way', built);
    } finally {
      signingIn.mockRestore();
    }
    expect((await built.connection.status()).botName).toBe('geniro2');
  });

  it('does not forget a sign-in Slack kept when the app could not be installed', async () => {
    tool.goes('refused unrevoked');
    const built = await commanded();
    built.setup.submit(CODE);
    await until(built, 'unrevoked');
    tool.goes('');
    built.setup.retrySignOut();
    await failedWith('You may not add apps', built);
    expect(tool.signedOut()).toBe(true);
  });

  it('asks Slack again by itself, and deletes the sign-in when it never says so', async () => {
    const built = await commanded();
    const asked = vi
      .spyOn(SlackCliService.prototype, 'signOut')
      .mockResolvedValue(false);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    try {
      built.setup.submit(CODE);
      await until(built, 'unrevoked');
      expect(asked).toHaveBeenCalledOnce();
      await vi.advanceTimersByTimeAsync(SIGN_OUT_FOR_MS / 2);
      built.setup.retrySignOut();
      await until(built, 'unrevoked');
      expect(existsSync(tool.folder)).toBe(true);
      await vi.advanceTimersByTimeAsync(
        SIGN_OUT_FOR_MS / 2 + SIGN_OUT_EVERY_MS,
      );
      await failedWith('never said that its tool is signed out', built);
    } finally {
      vi.useRealTimers();
      asked.mockRestore();
    }
    expect(built.setup.current()?.appUrl).toBe('https://api.slack.com/apps/A1');
    expect((await built.connection.status()).state).toBe('none');
    await gone();
    await built.connection.connect(TOKENS);
    await connected(built);
  });

  it('asks for a code where the sign-in names an organisation and not the workspace', async () => {
    tool.goes('org');
    const built = await commanded();
    built.setup.submit(CODE);
    await connected(built);
    const status = await built.connection.status();
    expect(status.owner).toBeNull();
    expect(status.code).not.toBeNull();
  });

  it('tells why there is no command, and offers another go', async () => {
    tool.goes('offline');
    const built = daemon();
    await built.setup.start();
    await failedWith('HTTP request failed', built);
    tool.goes('');
    await commanded(built);
  });

  it('takes back a sign-in Geniro was stopped in the middle of', async () => {
    leftSignedIn();
    const built = daemon();
    await expect(built.connection.connect(TOKENS)).rejects.toThrow(
      'still be signed in',
    );
    built.setup.onApplicationBootstrap();
    await until(built, 'unrevoked');
    tool.goes('');
    built.setup.retrySignOut();
    await gone();
    expect(built.setup.current()).toBeNull();
    expect(tool.calls()).toEqual([
      'logout --all',
      'logout --all',
      'logout --all',
    ]);
  });

  it('opens a connection that stands beside such a sign-in only once Slack took it back, asked for or not', async () => {
    const built = await launchedBesideSignIn();
    const { connections } = slack;
    await until(built, 'unrevoked');
    await waitsForSignOut(built);
    built.connection.reopen();
    await quiet();
    await waitsForSignOut(built);
    expect(slack.connections).toBe(connections);

    tool.goes('');
    built.setup.retrySignOut();
    await connected(built);
    expect(tool.signedOut()).toBe(true);
    expect((await built.connection.status()).botName).toBe('geniro');
  });

  it('opens it by itself once the wait is over, though Slack never took the sign-in back', async () => {
    const asked = vi
      .spyOn(SlackCliService.prototype, 'signOut')
      .mockResolvedValue(false);
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    let built: Daemon;
    let connections: number;
    try {
      built = await launchedBesideSignIn();
      connections = slack.connections;
      await waitsForSignOut(built);
      await vi.advanceTimersByTimeAsync(SIGN_OUT_FOR_MS - SIGN_OUT_EVERY_MS);
      await waitsForSignOut(built);
      expect(slack.connections).toBe(connections);
      await vi.advanceTimersByTimeAsync(2 * SIGN_OUT_EVERY_MS);
      await failedWith('never said that its tool is signed out', built);
      await quiet();
    } finally {
      vi.useRealTimers();
      asked.mockRestore();
    }
    await connected(built);
    expect(slack.connections).toBe(connections + 1);
  });

  it('starts nothing while Slack is connected', async () => {
    const built = daemon();
    await built.connection.connect(TOKENS);
    await expect(built.setup.start()).rejects.toThrow('connected already');
    expect(tool.calls()).toEqual([]);
  });

  it('forgets a command that was given up', async () => {
    const built = await commanded();
    built.setup.cancel();
    expect(built.setup.current()).toBeNull();
    await gone();
    expect(tool.calls()).toEqual(['login --no-prompt']);
    expect(() => built.setup.submit(CODE)).toThrow('no longer open');
  });
});
