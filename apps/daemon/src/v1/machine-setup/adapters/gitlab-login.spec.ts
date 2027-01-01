import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { beforeEach, describe, expect, it } from 'vitest';

import { tempDir } from '../../agents/__tests__/temp-dir';
import { redactSecrets } from '../../diagnostics/utils/redact';
import {
  type HostStand,
  markOfSecret,
  OwnSignInError,
  type SignInAsk,
} from '../../machines/adapters/machine-login';
import { FakeGitlab, FakeGlab } from '../__tests__/fake-glab';
import { type GitlabGrant, GitlabMachineLogin } from './gitlab-login';

const DAY_MS = 86_400_000;
const COM = 'gitlab.com';
const WORK = 'git.work.test:8443';

let gitlab: FakeGitlab;
let clock: number;
let mac: FakeGlab;
let macFolder: string;
let macLogin: GitlabMachineLogin;

class Server {
  readonly glab = new FakeGlab(gitlab);
  readonly folder = tempDir('gitlab-login-');
  readonly ref: { id: string; geniroId: string };
  hasGlab = true;
  login = this.started();

  constructor(readonly id: string) {
    this.ref = { id, geniroId: `${id}-0000-0000` };
  }

  /** The server after a start: what it knows is read from its folder. */
  started(): GitlabMachineLogin {
    return new GitlabMachineLogin(
      {
        place: { secretsFile: join(this.folder, 'secrets.json') },
        windowless: true,
      },
      this.glab.run,
      {
        fits: async () => this.hasGlab,
        install: async () => void (this.hasGlab = true),
      },
      () => clock,
    );
  }

  async stands(): Promise<HostStand[]> {
    return macLogin.hostsOf(this.ref, await this.login.read(), true);
  }

  /** One round of the setup: gives what is to be given, and answers how the hosts stand then. */
  async round(): Promise<Record<string, HostStand>> {
    const missing = (await this.stands()).flatMap(({ host, state }) =>
      state === 'give' ? [host] : [],
    );
    if (missing.length > 0) {
      const grant = await macLogin.grant(this.ref, ask(missing));
      await this.login.accept(grant, undefined, 'this-mac');
    }
    return Object.fromEntries(
      (await this.stands()).map((stand) => [stand.host, stand]),
    );
  }
}

const ask = (hosts: string[]): SignInAsk => ({
  signal: new AbortController().signal,
  hosts,
  renew: false,
  open: () => Promise.reject(new Error('asked')),
  waits: () => undefined,
  code: () => undefined,
});

/** Geniro of the Mac after a start. */
const startedMac = (): GitlabMachineLogin =>
  new GitlabMachineLogin(
    {
      place: { secretsFile: join(macFolder, 'secrets.json') },
      windowless: false,
    },
    mac.run,
    { fits: async () => true, install: async () => undefined },
    () => clock,
  );

const kept = (folder: string): string =>
  Object.values(
    JSON.parse(readFileSync(join(folder, 'secrets.json'), 'utf8')) as Record<
      string,
      Record<string, string>
    >,
  )
    .flatMap((service) => Object.values(service))
    .map((value) => Buffer.from(value, 'base64url').toString())
    .join();

beforeEach(() => {
  clock = Date.parse('2027-01-01T12:00:00Z');
  gitlab = new FakeGitlab();
  gitlab.now = () => clock;
  mac = new FakeGlab(gitlab);
  mac.logins.set(COM, { token: 'glo-ann-of-the-mac', renews: true });
  macFolder = tempDir('gitlab-mac-');
  macLogin = startedMac();
});

describe('a server and the GitLab of the user', () => {
  it('is given a token of its own with no press, and the login of the Mac is neither copied nor spent', async () => {
    const before = structuredClone([...mac.logins]);
    const one = new Server('one');
    const two = new Server('two');

    expect(await one.round()).toEqual({
      [COM]: { host: COM, state: 'in', by: 'this-mac' },
    });
    await two.round();

    const tokens = [one, two].map(({ glab }) => glab.logins.get(COM)!.token);
    expect(new Set([...tokens, 'glo-ann-of-the-mac']).size).toBe(3);
    expect(gitlab.tokens).toMatchObject([
      { name: 'Geniro server one-0000', until: '2027-12-27' },
      { name: 'Geniro server two-0000', until: '2027-12-27' },
    ]);
    expect(one.glab.setUpGit).toBe(1);
    expect([...mac.logins]).toEqual(before);
    expect(mac.calls.map((args) => args.slice(0, 2).join(' '))).not.toContain(
      'auth login',
    );
  });

  it('asks for code and merge requests alone, never for tokens, keys or settings', async () => {
    await new Server('one').round();
    const asked = JSON.stringify(gitlab.tokens[0]!.scopes);
    expect(asked).toContain('push_code');
    expect(asked).toContain('create_merge_request');
    expect(asked).not.toMatch(
      /token|key|admin|setting|(?:create|update|delete)_(?:project|member)|variable/u,
    );
  });

  it('holds the token in glab alone: in no argument, no log and no store of Geniro', async () => {
    const server = new Server('one');
    await server.round();
    const { token } = gitlab.tokens[0]!;

    expect([...mac.calls, ...server.glab.calls].flat().join(' ')).not.toContain(
      token,
    );
    expect(kept(macFolder)).not.toContain(token);
    expect(kept(server.folder)).not.toContain(token);
    expect(redactSecrets(`it was ${token}`)).not.toContain(token);
    expect(JSON.stringify(await server.stands())).not.toContain(token);
  });

  it('is no matter of a Mac whose glab is signed in to nothing', async () => {
    await expect(macLogin.isOnMac()).resolves.toBe(true);
    mac.logins.clear();
    await expect(startedMac().isOnMac()).resolves.toBe(false);
  });

  it('makes nothing a second time over a restart of either side', async () => {
    const server = new Server('one');
    await server.round();
    macLogin = startedMac();
    server.login = server.started();
    await server.login.load();
    expect((await server.round())[COM]).toMatchObject({
      state: 'in',
      by: 'this-mac',
    });
    expect(gitlab.tokens).toHaveLength(1);
  });

  it('is renewed before the end, and the token before it is revoked only once the new one is in use', async () => {
    const server = new Server('one');
    await server.round();
    const first = gitlab.tokens[0]!.token;
    clock += 325 * DAY_MS;
    await server.round();
    expect(gitlab.tokens).toHaveLength(1);

    clock += 10 * DAY_MS;
    expect((await server.round())[COM]).toMatchObject({ state: 'in' });
    expect(server.glab.logins.get(COM)!.token).not.toBe(first);
    expect(gitlab.tokens.map(({ token }) => token)).toEqual([
      server.glab.logins.get(COM)!.token,
    ]);
    expect(gitlab.refused.has(first)).toBe(true);
  });

  it('takes the life a GitLab with a shorter limit gives', async () => {
    gitlab.maxDays = 90;
    const server = new Server('one');
    expect((await server.round())[COM]).toMatchObject({ state: 'in' });
    expect(gitlab.tokens).toMatchObject([{ until: '2027-04-01' }]);
  });

  it('is given the access token of a Mac signed in by one, under the name its SSH answers by', async () => {
    mac.logins.clear();
    mac.logins.set(WORK, {
      token: 'glpat-ann-of-the-mac',
      renews: false,
      sshHost: 'ssh.work.test',
    });
    const server = new Server('one');
    expect(await server.round()).toEqual({
      [WORK]: { host: WORK, state: 'in', by: 'this-mac' },
    });
    expect(server.glab.logins.get(WORK)).toMatchObject({
      token: 'glpat-ann-of-the-mac',
      sshHost: 'ssh.work.test',
    });
    expect(gitlab.tokens).toEqual([]);
  });

  it('goes on where another GitLab does not answer', async () => {
    mac.logins.set(WORK, { token: 'glo-ann-at-work', renews: true });
    gitlab.silent.add(WORK);
    const stands = await new Server('one').round();
    expect(stands[COM]).toMatchObject({ state: 'in' });
    expect(stands[WORK]).toMatchObject({
      state: 'failed',
      why: expect.stringContaining('did not answer'),
    });
  });

  it.each([
    [
      'is too old for a token of a server',
      { status: 400, body: '{"error":"scopes is missing"}' },
    ],
    ['forbids it', { status: 403, body: '{"message":"403 Forbidden"}' }],
  ])(
    'is left to a code where its GitLab %s, and is asked no second time',
    async (_, refusal) => {
      gitlab.refuses.set(COM, refusal);
      const server = new Server('one');
      expect((await server.round())[COM]).toMatchObject({ state: 'code' });
      const { length } = gitlab.asked;
      await server.round();
      expect(gitlab.asked).toHaveLength(length);
    },
  );

  it('keeps a sign-in of its owner, and is given nothing over one', async () => {
    const server = new Server('one');
    server.glab.logins.set(COM, { token: 'glpat-bob-own', renews: false });
    expect((await server.round())[COM]).toEqual({
      host: COM,
      state: 'in',
      by: 'server',
    });
    expect(gitlab.tokens).toEqual([]);
    await expect(
      server.login.accept(grantOf('glpat-ann-made-9')),
    ).rejects.toThrow(OwnSignInError);
    expect(server.glab.logins.get(COM)!.token).toBe('glpat-bob-own');
  });

  it('has its token revoked once its owner signed in there in its place', async () => {
    const server = new Server('one');
    await server.round();
    server.glab.logins.set(COM, { token: 'glpat-bob-own', renews: false });
    expect((await server.round())[COM]).toMatchObject({ by: 'server' });
    expect(gitlab.tokens).toEqual([]);
  });

  it('is not given another while GitLab refuses the one it has, until the user asks', async () => {
    const server = new Server('one');
    await server.round();
    gitlab.refused.add(gitlab.tokens[0]!.token);
    server.login = server.started();
    await server.login.load();

    expect((await server.round())[COM]).toMatchObject({
      state: 'ended',
      byCode: false,
    });
    clock += 2 * DAY_MS;
    expect((await server.round())[COM]).toMatchObject({ state: 'ended' });

    macLogin.tryAgain(server.ref);
    expect((await server.round())[COM]).toMatchObject({ state: 'in' });
  });

  it('makes one token a day at most for a server that keeps none', async () => {
    const server = new Server('one');
    for (let minute = 0; minute < 5; minute += 1) {
      await server.round();
      server.glab.logins.clear();
      clock += 60_000;
    }
    expect(gitlab.asked.filter(({ method }) => method === 'POST')).toHaveLength(
      1,
    );
    expect((await server.round())[COM]).toMatchObject({ state: 'failed' });
  });

  it('leaves alone a server that works by what another Mac gave', async () => {
    const server = new Server('one');
    await server.login.accept(grantOf('glpat-cid-made-7'), undefined, 'other');
    expect(
      await macLogin.hostsOf(server.ref, await server.login.read(), false),
    ).toEqual([{ host: COM, state: 'in', by: 'other-mac' }]);
  });

  it('says that the sign-in ended once glab of the Mac is signed out, and that only a code brings it back', async () => {
    const server = new Server('one');
    await server.round();
    mac.logins.clear();
    clock += DAY_MS;
    expect((await server.round())[COM]).toMatchObject({ state: 'in' });

    gitlab.refused.add(gitlab.tokens[0]!.token);
    clock += DAY_MS;
    expect((await server.round())[COM]).toMatchObject({
      state: 'ended',
      byCode: true,
    });
  });
});

describe('what was made for a server', () => {
  it('is revoked when the server never took it', async () => {
    const grant = await macLogin.grant(
      { id: 'one', geniroId: 'one-0000-0000' },
      ask([COM]),
    );
    expect(gitlab.tokens).toHaveLength(1);
    await macLogin.discard(grant);
    expect(gitlab.tokens).toEqual([]);
    expect(macLogin.unrevoked()).toEqual([]);
  });

  it('is revoked when its owner gives up between two servers of GitLab', async () => {
    mac.logins.set(WORK, { token: 'glo-ann-at-work', renews: true });
    const ended = new AbortController();
    const made = mac.run;
    const login = new GitlabMachineLogin(
      {
        place: { secretsFile: join(macFolder, 'secrets.json') },
        windowless: false,
      },
      async (args, ...rest) => {
        const answer = await made(args, ...rest);
        if (args.includes('POST')) {
          ended.abort(new Error('given up'));
        }
        return answer;
      },
      { fits: async () => true, install: async () => undefined },
      () => clock,
    );
    await expect(
      login.grant(
        { id: 'one', geniroId: 'one-0000-0000' },
        { ...ask([COM, WORK]), signal: ended.signal },
      ),
    ).rejects.toThrow('given up');
    expect(gitlab.tokens).toEqual([]);
  });

  it('is revoked with a server that answers nobody, over a restart, and the login of the Mac stays', async () => {
    const server = new Server('one');
    await server.round();
    await new Server('two').round();
    macLogin = startedMac();

    await macLogin.tidy((id) => id === 'one');

    expect(gitlab.tokens.map(({ name }) => name)).toEqual([
      'Geniro server two-0000',
    ]);
    expect(mac.logins.get(COM)!.token).toBe('glo-ann-of-the-mac');
    expect(gitlab.endedSessions).toEqual([]);
  });

  it('is named with where to end it while GitLab is silent, and revoked when it answers', async () => {
    await new Server('one').round();
    gitlab.silent.add(COM);
    await macLogin.tidy(() => true);
    expect(macLogin.unrevoked()).toEqual([
      {
        id: `${COM} 1`,
        host: COM,
        name: 'Geniro server one-0000',
        url: `https://${COM}/-/user_settings/personal_access_tokens`,
      },
    ]);

    gitlab.silent.clear();
    clock += 10 * 60_000;
    await macLogin.tidy(() => true);
    expect(gitlab.tokens).toEqual([]);
    expect(macLogin.unrevoked()).toEqual([]);
  });

  it('is not taken for revoked because another account of the Mac sees no such token', async () => {
    await new Server('one').round();
    mac.logins.set(COM, { token: 'glo-bob-of-the-mac', renews: true });
    macLogin = startedMac();
    await macLogin.tidy(() => true);
    expect(gitlab.tokens).toHaveLength(1);
    expect(macLogin.unrevoked()).toHaveLength(1);
  });
});

describe('what a server does with it', () => {
  const byCode: GitlabGrant = {
    hosts: [
      {
        host: COM,
        user: null,
        kind: 'code',
        token: null,
        mark: null,
        before: null,
        sshHost: null,
      },
    ],
  };

  it('erases what it was given when it is taken back, and nothing else', async () => {
    const server = new Server('one');
    await server.round();
    server.glab.logins.set(WORK, { token: 'glpat-bob-own', renews: false });
    expect(await server.login.forget()).toBe('ended');
    expect([...server.glab.logins.keys()]).toEqual([WORK]);
    expect(gitlab.endedSessions).toEqual([]);
  });

  it('ends a session made there by a code, at its GitLab too', async () => {
    const server = new Server('one');
    server.glab.logins.set(COM, { token: 'glo-ann-on-one', renews: true });
    await server.login.accept(byCode, undefined, 'this-mac');
    expect(await server.login.forget()).toBe('ended');
    expect(gitlab.endedSessions).toEqual(['glo-ann-on-one']);
    expect([...server.glab.logins]).toEqual([]);
  });

  it('knows whose it is though it was stopped before glab had it', async () => {
    const server = new Server('one');
    server.glab.broken.add('auth login');
    await expect(
      server.login.accept(grantOf('glpat-ann-made-9')),
    ).rejects.toThrow('auth login');
    server.glab.broken.clear();
    await server.login.accept(grantOf('glpat-ann-made-10'));
    expect(server.glab.logins.get(COM)!.token).toBe('glpat-ann-made-10');
  });

  it('asks for glab where there is none, and reads the hosts once it is there', async () => {
    const server = new Server('one');
    server.hasGlab = false;
    expect(await server.login.read()).toMatchObject({
      blocked: { reason: expect.stringContaining('not installed') },
      hosts: [],
    });
    await server.login.equip();
    expect(await server.login.read()).toMatchObject({ blocked: null });
  });
});

function grantOf(token: string): GitlabGrant {
  return {
    hosts: [
      {
        host: COM,
        user: 'ann',
        kind: 'made',
        token,
        mark: markOfSecret(token),
        before: null,
        sshHost: null,
      },
    ],
  };
}
