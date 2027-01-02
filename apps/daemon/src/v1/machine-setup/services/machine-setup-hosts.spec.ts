import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { environment } from '../../../environments';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import type { MachineSync } from '../../machine-sync/services/machine-sync.service';
import {
  type HostReading,
  type HostStand,
  type LoginOffer,
  type LoginReading,
  MachineLogin,
  type MachineRef,
  type SignInAsk,
} from '../../machines/adapters/machine-login';
import type { MachineClient } from '../../machines/services/machine-client.service';
import { MachineLinks } from '../../machines/services/machine-links.service';
import type { SetupRow } from '../machine-setup.types';
import type { MachineLogins } from './machine-logins.service';
import { MachineSetup } from './machine-setup.service';
import { SeenSignIns } from './seen-sign-ins.service';

vi.mock('../../agents/utils/installed-agent', () => ({
  isInstalled: () => false,
}));

const COM = 'gitlab.com';
const WORK = 'git.work.test';

const grantSchema = z.object({
  hosts: z.array(z.object({ host: z.string(), kind: z.string() }).loose()),
});

/** A sign-in of several hosts: `com` the Mac gives by itself, `work` takes a code alone. */
class HostsLogin extends MachineLogin<z.infer<typeof grantSchema>> {
  readonly id = 'gitlab';
  readonly title = 'GitLab';
  readonly lacks = 'full GitLab access';
  readonly everyServer = false;
  readonly vendor = {
    account: 'GitLab',
    vendor: 'GitLab',
    endUrl: null,
    endWhere: 'there',
  };
  protected readonly grantSchema = grantSchema;
  onMac: string[] = [COM, WORK];
  byCode = new Set([WORK]);
  fails: string | null = null;
  readonly granted: string[][] = [];
  readonly tidied: ((id: string) => boolean)[] = [];
  again = 0;
  left: ReturnType<MachineLogin<unknown>['unrevoked']> = [];

  constructor() {
    super(
      { place: { secretsFile: '/nowhere' }, windowless: false },
      async () => null,
    );
  }

  isOnMac = async () => this.onMac.length > 0;
  offer = async (): Promise<LoginOffer> => ({
    kind: 'unavailable',
    reason: 'none',
    fix: null,
  });
  override async hostsOf(
    _machine: MachineRef,
    { hosts }: LoginReading,
  ): Promise<HostStand[]> {
    const known = hosts ?? [];
    return [...new Set([...this.onMac, ...known.map(({ host }) => host)])].map(
      (host): HostStand => {
        const there = known.find((one) => one.host === host);
        if (there?.standing === 'held' || there?.standing === 'own') {
          return {
            host,
            state: 'in',
            by: there.standing === 'own' ? 'server' : 'this-mac',
          };
        }
        if (there?.standing === 'ended') {
          return { host, state: 'ended', why: 'It ended.', byCode: true };
        }
        return this.byCode.has(host)
          ? { host, state: 'code', why: 'It needs a code.' }
          : { host, state: 'give', isIn: false };
      },
    );
  }
  async grant(
    _machine: MachineRef,
    { hosts }: SignInAsk,
  ): Promise<z.infer<typeof grantSchema>> {
    this.granted.push([...hosts]);
    if (this.fails !== null) {
      throw new Error(this.fails);
    }
    return { hosts: hosts.map((host) => ({ host, kind: 'made' })) };
  }
  protected markOf = () => null;
  override tryAgain = () => void (this.again += 1);
  override tidy = async (isGone: (id: string) => boolean) =>
    void this.tidied.push(isGone);
  override unrevoked = () => this.left;
}

/** The Geniro of a server, as far as one sign-in goes. */
class Server {
  hosts: HostReading[] | null = [];
  /** Hosts whose sign-in breaks off there. */
  readonly broken = new Set<string>();
  hasGlab = true;
  isOld = false;
  equipped = 0;
  brokenDownload = false;
  session = {
    id: 's1',
    status: 'waiting',
    code: 'WXYZ-9876' as string | null,
    url: `https://${WORK}/oauth/device` as string | null,
    message: null as string | null,
    needsToken: false,
  };
  cancelled = false;
  readonly asked: unknown[] = [];

  json({
    method,
    path,
    body,
  }: {
    method: string;
    path: string;
    body?: unknown;
  }): unknown {
    if (path === '/v1/machine-intake') {
      return {
        term: '1',
        agents: [],
        logins: this.isOld
          ? []
          : [
              {
                id: 'gitlab',
                standing: 'missing',
                mark: null,
                from: null,
                blocked: this.hasGlab
                  ? null
                  : {
                      reason: 'glab is not installed on this server.',
                      fix: null,
                    },
                hosts: this.hosts,
              },
            ],
      };
    }
    if (path.endsWith('/equip')) {
      this.equipped += 1;
      if (this.brokenDownload) {
        throw new Error('gitlab.com did not give it.');
      }
      this.hasGlab = true;
      return null;
    }
    if (method === 'PUT') {
      const { grant } = body as { grant: z.infer<typeof grantSchema> };
      for (const { host } of grant.hosts) {
        if (this.broken.has(host)) {
          throw new Error(`glab auth login did not work for ${host}`);
        }
        this.signIn(host, 'held');
      }
      return null;
    }
    if (path.startsWith('/v1/code-accounts/sign-ins')) {
      if (method === 'POST') {
        this.asked.push(body);
      }
      this.cancelled ||= method === 'DELETE';
      return { ...this.session, host: 'gitlab', server: WORK };
    }
    return path.endsWith('/clock') ? null : undefined;
  }

  signIn(host: string, standing: HostReading['standing']): void {
    this.hosts = [
      ...(this.hosts ?? []).filter((one) => one.host !== host),
      { host, standing, mark: null, answers: true },
    ];
  }
}

describe('a sign-in of several hosts on its line of the setup', () => {
  let server: Server;
  let login: HostsLogin;
  let links: MachineLinks;
  let setup: MachineSetup;
  let seen: SeenSignIns;
  const browser = vi.fn(async () => undefined);
  const { userDataDir } = environment;

  const connect = (...ids: string[]): void =>
    links.set({
      machines: ids.map((id) => ({
        id,
        name: id,
        geniroId: `geniro-${id}`,
        state: 'ready',
        silentSince: null,
        port: 1,
        session: `session-of-${id}-0123456789`,
      })),
      gitIdentity: null,
    });
  const row = (): SetupRow | undefined =>
    setup.read().machines[0]?.rows.find(({ id }) => id === 'gitlab');
  const settled = (): Promise<void> =>
    vi.waitFor(() => {
      const [machine] = setup.read().machines;
      expect(machine!.rows.length).toBeGreaterThan(0);
      expect(machine!.running).toBe(false);
    });
  const start = async (): Promise<void> => {
    connect('one');
    await settled();
  };

  beforeEach(() => {
    Object.assign(environment, {
      userDataDir: mkdtempSync(join(tmpdir(), 'machine-setup-hosts-')),
    });
    browser.mockClear();
    server = new Server();
    login = new HostsLogin();
    links = new MachineLinks();
    seen = new SeenSignIns();
    setup = new MachineSetup(
      links,
      {
        call: async (_link: unknown, channel: string) =>
          channel === 'geniro:detectClis' ? [] : false,
        json: async (_link: unknown, asked: never) => server.json(asked),
      } as unknown as MachineClient,
      {
        all: () => [{ agent: null, login }],
        signedOutHere: () => false,
      } as unknown as MachineLogins,
      { all: () => new Map() } as unknown as AgentAdapterRegistry,
      {
        onChanged: () => () => undefined,
        linesOf: () => [],
      } as unknown as MachineSync,
      browser,
      { ownId: async () => 'mac' } as unknown as ProfileIdentityService,
      seen,
    );
    setup.onApplicationBootstrap();
  });

  afterEach(async () => {
    setup.onModuleDestroy();
    await seen.settled();
    Object.assign(environment, { userDataDir });
  });

  it('gives what it can with no press, and offers a code for the rest', async () => {
    await start();
    expect(login.granted).toEqual([[COM]]);
    expect(row()).toMatchObject({
      actions: [{ kind: 'sign-in', host: WORK }],
      signIn: {
        standing: 'in',
        from: 'this-mac',
        hosts: [
          { host: COM, state: 'in', from: 'this-mac', why: null },
          {
            host: WORK,
            state: 'code',
            from: null,
            why: 'It needs a code.',
          },
        ],
      },
    });
    expect(browser).not.toHaveBeenCalled();
  });

  it('gives each host by itself, so that one that breaks off takes nothing from the other', async () => {
    login.byCode.clear();
    server.broken.add(WORK);
    await start();
    expect(login.granted).toEqual([[COM], [WORK]]);
    expect(row()!.signIn!.hosts).toEqual([
      { host: COM, state: 'in', from: 'this-mac', why: null },
      {
        host: WORK,
        state: 'failed',
        from: null,
        why: `glab auth login did not work for ${WORK}`,
      },
    ]);

    server.broken.clear();
    setup.press('one', { row: 'gitlab', kind: 'retry' });
    await vi.waitFor(() => expect(row()!.state).toBe('done'));
    expect(login.granted).toEqual([[COM], [WORK], [WORK]]);
  });

  it('gives nothing while the server cannot say yet which hosts it is signed in to', async () => {
    server.hosts = null;
    await start();
    expect(login.granted).toEqual([]);
    expect(row()).toMatchObject({
      state: 'waiting',
      signIn: { standing: 'waits' },
    });
  });

  it('has no line where neither the Mac nor the server knows a host, not for a moment', async () => {
    login.onMac = [];
    const shown: (SetupRow | undefined)[] = [];
    setup.onChanged(() => void shown.push(row()));
    await start();
    expect(row()).toBeUndefined();
    expect(shown.length).toBeGreaterThan(0);
    expect(shown.every((one) => one === undefined)).toBe(true);
  });

  it('has no line where the Geniro there is too old to know of it', async () => {
    server.isOld = true;
    await start();
    expect(row()).toBeUndefined();
    expect(login.granted).toEqual([]);
  });

  it('offers a sign-in of the server itself beside the one it was given', async () => {
    login.onMac = [COM];
    await start();
    expect(row()).toMatchObject({
      state: 'done',
      actions: [{ kind: 'sign-in', label: 'This server only', host: COM }],
    });
  });

  it('shows the code until it is typed, then that the server is signed in', async () => {
    await start();
    setup.press('one', { row: 'gitlab', kind: 'sign-in', host: WORK });
    await vi.waitFor(() =>
      expect(row()!.signIn).toMatchObject({
        standing: 'code',
        code: {
          host: WORK,
          code: 'WXYZ-9876',
          url: `https://${WORK}/oauth/device`,
          minutes: 5,
        },
        until: expect.any(String),
      }),
    );
    expect(row()!.actions).toMatchObject([{ kind: 'cancel' }]);
    expect(server.asked).toEqual([
      { target: { host: 'gitlab', server: WORK } },
    ]);

    server.signIn(WORK, 'own');
    server.session.status = 'done';
    await vi.waitFor(() =>
      expect(row()).toMatchObject({
        state: 'done',
        signIn: {
          standing: 'in',
          code: null,
          hosts: [{ from: 'this-mac' }, { host: WORK, from: 'server' }],
        },
      }),
    );
    // It is the server's own: Geniro keeps no word of it that could end it later.
    expect(login.granted).toEqual([[COM]]);
  });

  it('stands as before once the user gives up, and the server is told', async () => {
    await start();
    setup.press('one', { row: 'gitlab', kind: 'sign-in', host: WORK });
    await vi.waitFor(() => expect(row()!.signIn!.standing).toBe('code'));
    setup.press('one', { row: 'gitlab', kind: 'cancel' });
    await vi.waitFor(() => expect(server.cancelled).toBe(true));
    await vi.waitFor(() =>
      expect(row()!.signIn).toMatchObject({
        standing: 'in',
        code: null,
        problem: null,
      }),
    );
  });

  it.each(['https://evil.test/oauth/device', `http://${WORK}/oauth/device`])(
    'shows no code for a page that is not of the host: %s',
    async (url) => {
      login.onMac = [WORK];
      server.session.url = url;
      await start();
      setup.press('one', { row: 'gitlab', kind: 'sign-in', host: WORK });
      await vi.waitFor(() =>
        expect(row()!.signIn!.problem).toContain('not of this sign-in'),
      );
      expect(server.cancelled).toBe(true);
    },
  );

  it('names the command where the GitLab gives no code', async () => {
    login.onMac = [WORK];
    Object.assign(server.session, { status: 'failed', needsToken: true });
    await start();
    setup.press('one', { row: 'gitlab', kind: 'sign-in', host: WORK });
    await vi.waitFor(() =>
      expect(row()!.signIn!.problem).toContain('glab auth login'),
    );
  });

  it('signs in to no host that was not offered', async () => {
    await start();
    setup.press('one', { row: 'gitlab', kind: 'sign-in', host: 'evil.test' });
    await settled();
    expect(server.asked).toEqual([]);
  });

  it('puts glab on the server first', async () => {
    server.hasGlab = false;
    await start();
    expect(server.equipped).toBe(1);
    expect(row()!.signIn!.standing).toBe('in');
  });

  it('says why glab is not there, and tries again on a press alone', async () => {
    Object.assign(server, { hasGlab: false, brokenDownload: true });
    await start();
    expect(row()).toMatchObject({
      actions: [{ kind: 'retry' }],
      signIn: { standing: 'absent', problem: 'gitlab.com did not give it.' },
    });
    expect(login.granted).toEqual([]);

    server.brokenDownload = false;
    setup.press('one', { row: 'gitlab', kind: 'retry' });
    await vi.waitFor(() => expect(row()!.signIn!.standing).toBe('in'));
    expect(server.equipped).toBe(2);
  });

  it('says why nothing was given, and gives it on a press', async () => {
    login.onMac = [COM];
    login.fails = 'glab did not answer';
    await start();
    expect(row()).toMatchObject({
      state: 'needs-you',
      actions: [{ kind: 'retry' }],
      signIn: {
        standing: 'off',
        problem: 'glab did not answer',
        hosts: [{ host: COM, state: 'failed', why: 'glab did not answer' }],
      },
    });

    login.fails = null;
    setup.press('one', { row: 'gitlab', kind: 'retry' });
    await vi.waitFor(() => expect(row()!.state).toBe('done'));
    expect(login.again).toBe(1);
  });

  it('says that the only sign-in ended, until the user goes without it', async () => {
    login.onMac = [];
    server.signIn(WORK, 'ended');
    await start();
    expect(row()).toMatchObject({
      state: 'needs-you',
      actions: [{ kind: 'sign-in', host: WORK }],
      signIn: { standing: 'ended' },
    });
    setup.press('one', { row: 'gitlab', kind: 'leave' });
    await vi.waitFor(() =>
      expect(row()).toMatchObject({
        state: 'optional',
        signIn: { standing: 'off', problem: null },
      }),
    );
  });

  it('has what was made for a server ended once it is taken out, and names what was not', async () => {
    await start();
    login.left = [
      { id: '1', host: COM, name: 'Geniro server', url: `https://${COM}/` },
    ];
    expect(login.tidied.at(-1)!('one')).toBe(false);
    const before = login.tidied.length;
    connect();
    await vi.waitFor(() => expect(login.tidied.length).toBeGreaterThan(before));
    expect(login.tidied.at(-1)!('one')).toBe(true);
    expect(setup.read().unrevoked).toEqual(login.left);
  });
});
