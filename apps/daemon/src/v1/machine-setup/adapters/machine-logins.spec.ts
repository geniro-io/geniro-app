import { chmodSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { beforeEach, describe, expect, it, onTestFinished } from 'vitest';

import { ClaudeMachineLogin } from '../../agents/adapters/claude/claude-machine-login';
import { CodexMachineLogin } from '../../agents/adapters/codex/codex-machine-login';
import { redactSecrets } from '../../diagnostics/utils/redact';
import {
  type MachineLogin,
  type MachineLoginTools,
  markOfSecret,
  OwnSignInError,
} from '../../machines/adapters/machine-login';
import { FakeGh } from '../__tests__/fake-gh';
import { fakeOpenAi } from '../__tests__/fake-openai';
import { GithubMachineLogin } from './github-login';

const works = { now: null as boolean | null };
const chosen = { login: null as string | null };
let gh: FakeGh;
let openAi: ReturnType<typeof fakeOpenAi>;

const GITHUB_TOKEN = 'gho_ann_token_of_the_mac';

/** Every sign-in there is; a new one is added here and held to the same. */
const LOGINS: {
  name: string;
  /** What a process of the CLI must start with; a git host adds nothing. */
  launches: boolean;
  make: (tools: MachineLoginTools) => MachineLogin<unknown>;
  grant: unknown;
  secret: string;
}[] = [
  {
    name: 'claude',
    launches: true,
    make: (tools) =>
      new ClaudeMachineLogin(
        tools,
        async () => works.now,
        async () => undefined,
      ),
    grant: {
      token: 'claude-token-of-a-year',
      until: '2027-12-01T00:00:00.000Z',
    },
    secret: 'claude-token-of-a-year',
  },
  {
    name: 'codex',
    launches: true,
    make: (tools) =>
      new CodexMachineLogin(
        tools,
        async () => works.now,
        () => undefined,
        {
          userDataDir: '/data',
          ...openAi,
        },
      ),
    grant: {
      issuer: 'https://auth.openai.test',
      api: 'https://api.openai.test/v1',
      clientId: 'oaiapp_1',
      accessToken: 'codex-access-token',
      refreshToken: 'codex-refresh-token',
      expiresAt: '2026-12-29T12:00:00.000Z',
    },
    secret: 'codex-refresh-token',
  },
  {
    name: 'github',
    launches: false,
    make: (tools) =>
      new GithubMachineLogin(
        tools,
        (args, stdin) => gh.run(args, stdin),
        async () => chosen.login,
      ),
    grant: {
      token: GITHUB_TOKEN,
      mark: markOfSecret(GITHUB_TOKEN),
      user: 'ann',
    },
    secret: GITHUB_TOKEN,
  },
];

describe.each(LOGINS)(
  'the $name sign-in on a machine',
  ({ make, grant, secret, launches }) => {
    let folder: string;
    const secretsFile = (): string => join(folder, 'secrets.json');
    const on = (windowless: boolean): MachineLogin<unknown> =>
      make({ place: { secretsFile: secretsFile() }, windowless });

    beforeEach(() => {
      folder = mkdtempSync(join(tmpdir(), 'machine-login-'));
      works.now = null;
      gh = new FakeGh();
      openAi = fakeOpenAi();
    });

    it('works by what the Mac gave, over a restart, until it is forgotten', async () => {
      const machine = on(true);
      expect((await machine.read()).standing).toBe('missing');
      await machine.accept(grant);
      const restarted = on(true);
      await restarted.load();
      expect((await restarted.read()).standing).toBe('held');
      expect(
        JSON.stringify(restarted.launch()) !==
          JSON.stringify(on(true).launch()),
      ).toBe(launches);

      await restarted.forget();
      const after = on(true);
      await after.load();
      expect((await after.read()).standing).toBe('missing');
      expect(after.launch()).toEqual(on(true).launch());
    });

    it('keeps it in a file of its owner alone and out of the log', async () => {
      await on(true).accept(grant);
      expect(statSync(secretsFile()).mode & 0o077).toBe(0);
      expect(redactSecrets(`it was ${secret}`)).not.toContain(secret);
    });

    it('changes nothing of how agents start on the Mac that gave it', async () => {
      await on(true).accept(grant);
      const mac = on(false);
      await mac.load();
      expect(mac.launch()).toEqual({ args: [], env: {} });
    });

    it('gives way to a sign-in of its owner there, and says when that one ended', async () => {
      const machine = on(true);
      await machine.accept(grant);
      await machine.ownedHere();
      expect(readFileSync(secretsFile(), 'utf8')).not.toContain(
        Buffer.from(secret).toString('base64url').slice(4, 20),
      );
      works.now = true;
      gh.signIn('bob', 'gho_bob_own');
      expect((await on(true).read()).standing).toBe('own');
      expect((await machine.read()).standing).toBe('own');
    });

    it('takes nothing over a sign-in of its owner: late, after a restart, or after Remove', async () => {
      const machine = on(true);
      await machine.ownedHere();
      await expect(machine.accept(grant)).rejects.toThrow(OwnSignInError);
      const restarted = on(true);
      await restarted.load();
      await expect(restarted.accept(grant)).rejects.toThrow(OwnSignInError);
      expect(await restarted.forget()).toBe('nothing');
      await expect(restarted.accept(grant)).rejects.toThrow(OwnSignInError);
      expect(restarted.launch()).toEqual(on(true).launch());
    });

    it('takes nothing given before it was taken back, and erases what was being taken', async () => {
      const machine = on(true);
      const taking = machine.accept(grant);
      const end = machine.forget();
      const late = machine.accept(grant, () => false);
      await taking;
      expect(await end).toBe('ended');
      await expect(late).rejects.toThrow('taken out');
      expect((await machine.read()).standing).toBe('missing');
      expect(gh.accounts).toEqual([]);
      expect(readFileSync(secretsFile(), 'utf8')).not.toContain(
        Buffer.from(secret).toString('base64url').slice(4, 20),
      );
    });

    it('says that it is still there when it cannot be erased, works by it no more, and erases it when asked again', async () => {
      const machine = on(true);
      await machine.accept(grant);
      chmodSync(folder, 0o500);
      expect(await machine.forget()).toBe('left');
      expect(machine.launch()).toEqual(on(true).launch());
      chmodSync(folder, 0o700);
      expect(await machine.forget()).toBe('ended');
      const after = on(true);
      await after.load();
      expect((await after.read()).standing).toBe('missing');
    });
  },
);

describe('the ChatGPT session of a machine', () => {
  it('is ended by the token it holds last, though it was renewing when it was taken back', async () => {
    openAi = fakeOpenAi();
    const { make, grant } = LOGINS[1]!;
    const machine = make({
      place: {
        secretsFile: join(
          mkdtempSync(join(tmpdir(), 'machine-login-')),
          'secrets.json',
        ),
      },
      windowless: true,
    });
    await machine.accept({
      ...(grant as object),
      expiresAt: new Date().toISOString(),
    });
    const [, end] = await Promise.all([machine.renew(), machine.forget()]);
    expect(end).toBe('ended');
    expect(openAi.posted.map(({ to }) => to)).toEqual(['token', 'revoke']);
    expect(openAi.posted[1]!.form.get('token')).toBe('refresh-token-1');
    expect(machine.grantHeld()).toBeNull();
  });
});

describe('the GitHub sign-in', () => {
  const { make, grant, secret } = LOGINS[2]!;
  let folder: string;
  const machine = async (): Promise<MachineLogin<unknown>> => {
    const login = make({
      place: { secretsFile: join(folder, 'secrets.json') },
      windowless: true,
    });
    await login.load();
    return login;
  };

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'machine-login-'));
    gh = new FakeGh();
  });

  it('tells whose it is, so that a server takes it back from that account alone', async () => {
    gh.signIn('ann', GITHUB_TOKEN);
    const given = await (
      await machine()
    ).grant({ id: 'm', geniroId: 'g' }, {} as never);
    expect(given).toMatchObject(grant as object);
  });

  it('is of the account chosen in Settings, whichever gh works as, or of none', async () => {
    gh.signIn('ann', GITHUB_TOKEN);
    gh.signIn('bob', 'gho_bob_active');
    onTestFinished(() => void (chosen.login = null));
    chosen.login = 'ann';
    const mac = await machine();
    const given = await mac.grant({ id: 'm', geniroId: 'g' }, {} as never);
    expect(given).toMatchObject({ token: GITHUB_TOKEN, user: 'ann' });
    expect(await mac.offer()).toMatchObject({
      kind: 'ready',
      mark: markOfSecret(GITHUB_TOKEN),
    });
    chosen.login = 'cid';
    expect(await mac.offer()).toMatchObject({
      kind: 'unavailable',
      reason: expect.stringContaining('as cid'),
    });
  });

  it('is taken back though git could not be set up for it', async () => {
    gh.broken.add('setup-git');
    await expect((await machine()).accept(grant)).rejects.toThrow('setup-git');
    expect(gh.accounts).toHaveLength(1);
    expect(await (await machine()).forget()).toBe('ended');
    expect(gh.accounts).toEqual([]);
  });

  it('is brought to its end where it stopped halfway, with nothing given again', async () => {
    gh.broken.add('setup-git');
    await expect((await machine()).accept(grant)).rejects.toThrow('setup-git');
    const restarted = await machine();
    expect((await restarted.read()).standing).toBe('refused');
    gh.broken.clear();
    expect((await restarted.read()).standing).toBe('held');
    expect(gh.setUpGit).toBe(1);
    expect(gh.calls.filter(([, verb]) => verb === 'login')).toHaveLength(1);
  });

  it('is still its own when the next one could not be given', async () => {
    const login = await machine();
    await login.accept(grant);
    gh.broken.add('login');
    const next = 'gho_ann_the_next_one';
    await expect(
      login.accept({ token: next, mark: markOfSecret(next), user: 'ann' }),
    ).rejects.toThrow('auth login');
    expect((await login.read()).standing).toBe('refused');
    expect(await login.forget()).toBe('ended');
    expect(gh.accounts).toEqual([]);
  });

  it.each([
    ['that would end it everywhere', false],
    ['too old to end one', true],
  ])(
    'is erased there by a gh %s, and the Mac goes on by it',
    async (_, old) => {
      gh.old = old;
      const login = await machine();
      await login.accept(grant);
      expect(await login.forget()).toBe('ended');
      expect(gh.accounts).toEqual([]);
      expect([...gh.revoked]).toEqual([]);
    },
  );

  it('is never ended everywhere because it could not be erased there', async () => {
    const login = await machine();
    await login.accept(grant);
    gh.broken.add('logout');
    await login.forget().catch(() => undefined);
    const signOuts = gh.calls.filter(([, verb]) => verb === 'logout');
    expect(signOuts).not.toEqual([]);
    for (const args of signOuts) {
      expect(args).toContain('--no-revoke');
    }
  });

  it('leaves the account the owner signed in to there: never replaced, never signed out', async () => {
    const own = { user: 'bob', token: 'gho_bob_own' };
    gh.signIn(own.user, own.token);
    await expect((await machine()).accept(grant)).rejects.toThrow(
      OwnSignInError,
    );
    expect(gh.accounts).toEqual([own]);

    gh.accounts.length = 0;
    const login = await machine();
    await login.accept(grant);
    gh.signIn(own.user, own.token);
    expect((await login.read()).standing).toBe('own');
    expect(await login.forget()).toBe('ended');
    expect(gh.accounts).toEqual([own]);
  });

  it('goes to gh through stdin and is kept nowhere else', async () => {
    await (await machine()).accept(grant);
    expect(gh.active?.token).toBe(secret);
    expect(gh.calls.flat()).not.toContain(secret);
    const kept = Object.values(
      JSON.parse(readFileSync(join(folder, 'secrets.json'), 'utf8'))[
        'geniro.held-login'
      ] as Record<string, string>,
    ).map((value) => Buffer.from(value, 'base64url').toString());
    expect(kept.join()).not.toContain(secret);
  });
});
