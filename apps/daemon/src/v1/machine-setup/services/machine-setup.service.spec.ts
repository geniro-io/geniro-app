import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { environment } from '../../../environments';
import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import type { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { isInstalled } from '../../agents/utils/installed-agent';
import type {
  MachineSync,
  SyncLine,
} from '../../machine-sync/services/machine-sync.service';
import {
  type LoginOffer,
  type LoginStanding,
  MachineLogin,
  type MachineRef,
  type SignInAsk,
} from '../../machines/adapters/machine-login';
import {
  MachineAnswerLost,
  type MachineClient,
  MachineRefusal,
} from '../../machines/services/machine-client.service';
import { MachineLinks } from '../../machines/services/machine-links.service';
import { AgentKind } from '../../runs/runs.types';
import type { SetupRow, SignInStanding } from '../machine-setup.types';
import {
  type KnownLogin,
  type MachineLogins,
  OWN_SIGN_IN_CODE,
} from './machine-logins.service';
import { MachineSetup } from './machine-setup.service';
import { SeenSignIns } from './seen-sign-ins.service';

vi.mock('../../agents/utils/installed-agent', () => ({ isInstalled: vi.fn() }));

const THIS_MAC = '0f8fad5b-d9cb-469f-a165-70867728950e';
const OTHER_MAC = '7c9e6679-7425-40de-944b-e07fc1f90ae7';

/** A sign-in asked for once on the Mac, then given to every machine. */
class SharedLogin extends MachineLogin<{ word: string }> {
  readonly id = 'claude';
  readonly title = 'Shared';
  readonly lacks = 'something of its own';
  readonly everyServer = true;
  readonly vendor = {
    account: 'Shared',
    vendor: 'Vendor',
    endUrl: null,
    endWhere: 'in its settings',
  };
  protected readonly grantSchema = z.object({ word: z.string() });
  word: string | null = null;
  asked = 0;
  fails: string | null = null;
  /** The CLI opens the page by itself. */
  opensItself = false;
  readonly discarded: string[] = [];

  constructor() {
    super(
      { place: { secretsFile: '/nowhere' }, windowless: false },
      async () => null,
    );
  }

  async offer(): Promise<LoginOffer> {
    return this.word === null
      ? { kind: 'ask', button: 'Continue', why: null }
      : { kind: 'ready', mark: this.word, until: null };
  }

  async grant(_machine: MachineRef, ask: SignInAsk): Promise<{ word: string }> {
    if (this.fails !== null) {
      throw new Error(this.fails);
    }
    if (this.opensItself) {
      ask.waits();
      await new Promise((_, reject) => {
        ask.signal.addEventListener('abort', () =>
          reject(ask.signal.reason as Error),
        );
      });
    }
    if (this.word === null) {
      await ask.open('https://vendor.test/sign-in');
      this.asked += 1;
      this.word = `word-${this.asked}`;
    }
    return { word: this.word };
  }

  override async discard({ word }: { word: string }): Promise<void> {
    this.discarded.push(word);
  }

  override async refused(mark: string | null): Promise<void> {
    if (mark === this.word) {
      this.word = null;
    }
  }

  protected markOf({ word }: { word: string }): string {
    return word;
  }
}

/** What stands on one machine, answering as its Geniro does. */
class Server {
  installed: AgentKind[] = [];
  readonly installs: AgentKind[] = [];
  brokenInstaller = false;
  git = false;
  timeZone: string | null = null;
  held: string | null = null;
  /** The Mac whose sign-in it holds. */
  from: string | null = null;
  standing: LoginStanding = 'missing';
  /** The agent whose CLI says only whether somebody is signed in. */
  other: LoginStanding = 'missing';
  given = 0;
  term = 1;
  /** Takes what it is given and is silent about it. */
  losesAnswers = false;
  looks = 0;
  silent = false;
  readonly signIn = {
    status: 'waiting',
    returned: null as string | null,
    deaf: false,
    url: 'https://vendor.test/own',
    code: null as string | null,
    /** What the CLI makes of the browser's answer. */
    ends: 'succeeded',
    says: 'The code was refused.' as string | null,
  };
  cancelled = false;

  call(channel: string, [arg]: readonly unknown[]): unknown {
    this.requireAnswer();
    switch (channel) {
      case 'geniro:detectClis':
        return Object.values(AgentKind).map((kind) => ({
          kind,
          path: this.installed.includes(kind) ? `/bin/${kind}` : null,
        }));
      case 'geniro:installCli':
        this.installs.push(arg as AgentKind);
        if (this.brokenInstaller) {
          return { ok: false, reason: 'no room on the disk' };
        }
        this.installed.push(arg as AgentKind);
        return { ok: true };
      default:
        this.git ||= arg !== null;
        return this.git;
    }
  }

  json({
    method,
    path,
    body,
  }: {
    method: string;
    path: string;
    body?: unknown;
  }): unknown {
    this.requireAnswer();
    if (path === '/v1/machine-intake') {
      this.looks += 1;
      return {
        term: String(this.term),
        agents: this.installed,
        logins: [
          {
            id: 'claude',
            standing: this.standing,
            mark: this.held,
            from: this.from,
            blocked: null,
          },
          {
            id: AgentKind.Grok,
            standing: this.other,
            mark: null,
            from: null,
            blocked: null,
          },
        ],
      };
    }
    if (path.endsWith('/clock')) {
      this.timeZone = (body as { timeZone: string }).timeZone;
      return null;
    }
    if (method === 'PUT') {
      const { term, from, grant } = body as {
        term: string;
        from: string;
        grant: { word: string };
      };
      if (term !== String(this.term)) {
        throw new MachineRefusal(409, 'LOGIN_NOT_ASKED_FOR', 'taken out');
      }
      if (this.standing === 'own') {
        throw new MachineRefusal(409, OWN_SIGN_IN_CODE, 'signed in by itself');
      }
      this.given += 1;
      this.held = grant.word;
      this.from = from;
      this.standing = 'held';
      if (this.losesAnswers) {
        throw new MachineAnswerLost('it');
      }
      return null;
    }
    if (method === 'DELETE') {
      this.term += 1;
      this.held = null;
      this.standing = 'missing';
      return { unconfirmed: [], left: [] };
    }
    if (path.endsWith('/return')) {
      if (this.signIn.deaf) {
        throw new Error('The sign-in there did not take the answer.');
      }
      this.signIn.returned = (body as { query: string }).query;
      this.end(this.signIn.ends);
    }
    if (path.endsWith('/code')) {
      this.signIn.code = (body as { code: string }).code;
      this.end('succeeded');
    }
    if (path.endsWith('/cancel')) {
      this.cancelled = true;
    }
    return {
      id: 's1',
      agent: AgentKind.Claude,
      status: this.signIn.status,
      message: this.signIn.status === 'needs_code' ? null : this.signIn.says,
      url: this.signIn.url,
      returnsTo: { host: 'localhost', port: 45_917, path: '/callback' },
    };
  }

  private end(status: string): void {
    this.signIn.status = status;
    if (status === 'succeeded') {
      this.standing = 'own';
      this.held = null;
    }
  }

  private requireAnswer(): void {
    if (this.silent) {
      throw new Error('it is not answering');
    }
  }
}

describe('MachineSetup', () => {
  let links: MachineLinks;
  let servers: Map<string, Server>;
  let login: SharedLogin;
  let setup: MachineSetup;
  let browser: ReturnType<typeof vi.fn<(url: string) => Promise<void>>>;
  let signedOut: Set<AgentKind>;
  let seen: SeenSignIns;
  const { userDataDir } = environment;
  const standing = (id: string, row: string): SignInStanding | undefined =>
    rows(id)[row]?.signIn?.standing;
  const sync = {
    lines: [] as SyncLine[],
    again: vi.fn(async () => undefined),
    onChanged: () => () => undefined,
    linesOf: () => sync.lines,
  };

  const connect = (...ids: string[]): void =>
    links.set({
      machines: ids.map((id) => ({
        id,
        name: id,
        geniroId: `geniro-${id}`,
        state: servers.get(id)!.silent ? 'no-answer' : 'ready',
        silentSince: null,
        port: 1,
        session: `session-of-${id}-0123456789`,
      })),
      gitIdentity: { name: 'Ann', email: 'ann@example.com' },
    });
  const rows = (id: string): Record<string, SetupRow> =>
    Object.fromEntries(
      setup
        .read()
        .machines.find(({ machineId }) => machineId === id)!
        .rows.map((row) => [row.id, row]),
    );
  const settled = (id: string): Promise<void> =>
    vi.waitFor(() => {
      const state = setup
        .read()
        .machines.find(({ machineId }) => machineId === id)!;
      expect(state.rows.length).toBeGreaterThan(0);
      expect(state.running).toBe(false);
    });

  beforeEach(() => {
    vi.mocked(isInstalled).mockImplementation((kind) =>
      [AgentKind.Claude, AgentKind.Grok].some((known) => known === kind),
    );
    servers = new Map([
      ['one', new Server()],
      ['two', new Server()],
    ]);
    signedOut = new Set();
    Object.assign(environment, {
      userDataDir: mkdtempSync(join(tmpdir(), 'machine-setup-')),
    });
    seen = new SeenSignIns();
    sync.lines = [];
    sync.again.mockClear();
    login = new SharedLogin();
    links = new MachineLinks();
    browser = vi.fn(async () => undefined);
    const known: KnownLogin[] = [
      { agent: AgentKind.Claude, login },
      {
        agent: AgentKind.Grok,
        login: null,
        title: 'Grok',
        reason: 'No shared one.',
      },
    ];
    setup = new MachineSetup(
      links,
      {
        call: async (link: { id: string }, channel: string, args: unknown[]) =>
          servers.get(link.id)!.call(channel, args),
        json: async (link: { id: string }, asked: never) =>
          servers.get(link.id)!.json(asked),
      } as unknown as MachineClient,
      {
        all: () => known,
        signedOutHere: (agent: AgentKind) => signedOut.has(agent),
      } as MachineLogins,
      {
        all: () => new Map(known.map(({ agent }) => [agent, null])),
        for: (kind: AgentKind) => ({
          getConfig: () => ({
            identity: { shortName: kind },
            auth: {
              loginHosts: ['vendor.test'],
              signInPage: {
                host: 'vendor.test',
                asks: 'Let it in?',
                press: 'Yes',
              },
            },
          }),
        }),
      } as unknown as AgentAdapterRegistry,
      sync as unknown as MachineSync,
      browser,
      { ownId: async () => THIS_MAC } as ProfileIdentityService,
      seen,
    );
    setup.onApplicationBootstrap();
  });

  afterEach(async () => {
    setup.onModuleDestroy();
    await seen.settled();
    Object.assign(environment, { userDataDir });
  });

  it('gets a new server ready but for the sign-ins, and says what each waits for', async () => {
    connect('one');
    await settled('one');
    const server = servers.get('one')!;
    expect(setup.read().vendors).toEqual([
      {
        id: 'claude',
        account: 'Shared',
        vendor: 'Vendor',
        endUrl: null,
        endWhere: 'in its settings',
      },
    ]);
    expect(server.installed).toEqual([AgentKind.Claude, AgentKind.Grok]);
    expect(server.git).toBe(true);
    expect(server.timeZone).toBe(
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
    expect(rows('one').agents!.state).toBe('done');
    expect(rows('one').claude).toMatchObject({
      state: 'needs-you',
      actions: [
        { kind: 'grant', label: 'Continue' },
        { kind: 'sign-in', label: 'This server only' },
      ],
    });
    expect(rows('one')[AgentKind.Grok]).toMatchObject({
      state: 'needs-you',
      note: 'No shared one.',
      actions: [{ kind: 'sign-in' }],
    });
    expect(browser).not.toHaveBeenCalled();
  });

  it('lists what is kept in step before the sign-ins, names what stays, and looks again on a press', async () => {
    const line: SyncLine = {
      id: 'memory',
      title: 'Memory and knowledge',
      state: 'done',
      holds: ['12 notes', '3 documents'],
      stayed: ['One thing works only here.'],
      problem: null,
    };
    sync.lines = [
      line,
      { ...line, id: 'mcp-servers', state: 'failed', problem: 'It broke.' },
    ];
    connect('one');
    await settled('one');
    expect(Object.keys(rows('one'))).toEqual([
      'agents',
      'owner',
      'memory',
      'mcp-servers',
      'claude',
      AgentKind.Grok,
    ]);
    expect(rows('one').memory).toMatchObject({
      state: 'done',
      note: '12 notes, 3 documents',
      stays: ['One thing works only here.'],
      actions: [],
    });
    expect(rows('one')['mcp-servers']).toMatchObject({
      note: 'It broke.',
      actions: [{ kind: 'retry' }],
    });
    sync.again.mockClear();
    setup.press('one', { row: 'mcp-servers', kind: 'retry' });
    expect(sync.again).toHaveBeenCalledExactlyOnceWith('one');
  });

  it('lists every step from the start, and sets nothing up anew when the server is back', async () => {
    login.word = 'ready';
    const states: string[][] = [];
    setup.onChanged(() =>
      states.push(Object.values(rows('one')).map(({ state }) => state)),
    );
    connect('one');
    await settled('one');
    expect(states).toContainEqual(['waiting', 'waiting', 'waiting', 'waiting']);
    servers.get('one')!.silent = true;
    connect('one');
    servers.get('one')!.silent = false;
    states.length = 0;
    links.set({
      machines: links.all().map((link) => ({
        ...link,
        state: 'ready' as const,
        port: 2,
        session: 'another-session-0123456789',
      })),
      gitIdentity: null,
    });
    await settled('one');
    expect(states.flat()).not.toContain('working');
  });

  it('takes the git name by itself once this Mac has one', async () => {
    links.set({
      machines: [
        {
          id: 'one',
          name: 'one',
          geniroId: 'geniro-one',
          state: 'ready',
          silentSince: null,
          port: 1,
          session: 'session-of-one-0123456789',
        },
      ],
      gitIdentity: null,
    });
    await settled('one');
    expect(rows('one').owner!.state).toBe('needs-you');
    connect('one');
    await vi.waitFor(() => expect(rows('one').owner!.state).toBe('done'));
  });

  it('offers a sign-in this Mac does without too, and asks for none', async () => {
    signedOut = new Set([AgentKind.Claude, AgentKind.Grok]);
    connect('one');
    await settled('one');
    expect(rows('one').claude).toMatchObject({
      state: 'optional',
      actions: [{ kind: 'grant' }, { kind: 'sign-in' }],
    });
    expect(rows('one')[AgentKind.Grok]).toMatchObject({
      state: 'optional',
      actions: [{ kind: 'sign-in' }],
    });
    setup.press('one', { row: 'claude', kind: 'grant' });
    await vi.waitFor(() => expect(rows('one').claude!.state).toBe('done'));
  });

  it('asks once: the servers waiting and the ones added later are signed in by it', async () => {
    connect('one', 'two');
    await Promise.all([settled('one'), settled('two')]);
    setup.press('one', { row: 'claude', kind: 'grant' });
    await vi.waitFor(() => {
      expect(rows('one').claude!.state).toBe('done');
      expect(rows('two').claude!.state).toBe('done');
    });
    expect(login.asked).toBe(1);
    expect(servers.get('two')!.held).toBe('word-1');
  });

  it('gives nothing to another Geniro that took the place of the one it was made for', async () => {
    connect('one');
    await settled('one');
    browser.mockImplementation(async () => {
      links.set({
        machines: links
          .all()
          .map((link) => ({ ...link, geniroId: 'geniro-other' })),
        gitIdentity: null,
      });
    });
    setup.press('one', { row: 'claude', kind: 'grant' });
    await vi.waitFor(() =>
      expect(rows('one').claude!.note).toBe(
        'Another Geniro answers as one now, so nothing was given to it.',
      ),
    );
    expect(servers.get('one')!.given).toBe(0);
  });

  it('leaves the sign-in of another Mac in place while it works, and gives its own once that one is refused', async () => {
    login.word = 'mine';
    const server = servers.get('one')!;
    Object.assign(server, {
      standing: 'held',
      held: 'theirs',
      from: OTHER_MAC,
    });
    connect('one');
    await settled('one');
    expect(rows('one').claude).toMatchObject({
      state: 'done',
      note: 'Signed in from another Mac.',
    });
    expect(server.given).toBe(0);

    server.standing = 'refused';
    setup.press('one', { row: 'agents', kind: 'retry' });
    await vi.waitFor(() => expect(server.held).toBe('mine'));
    expect(server.from).toBe(THIS_MAC);
  });

  it('asks again when a server is refused, and gives the new one to all', async () => {
    login.word = 'spent';
    connect('one', 'two');
    await Promise.all([settled('one'), settled('two')]);
    servers.get('one')!.standing = 'refused';
    setup.press('one', { row: 'agents', kind: 'retry' });
    await vi.waitFor(() => expect(rows('one').claude!.state).toBe('needs-you'));
    setup.press('one', { row: 'claude', kind: 'grant' });
    await vi.waitFor(() => {
      expect(servers.get('one')!.held).toBe('word-1');
      expect(servers.get('two')!.held).toBe('word-1');
    });
  });

  it('gives nothing to a server its owner signed in to', async () => {
    login.word = 'ready';
    servers.get('one')!.standing = 'own';
    connect('one');
    await settled('one');
    expect(servers.get('one')!.given).toBe(0);
    expect(rows('one').claude!.state).toBe('done');
  });

  it('names what failed, goes on with the rest and tries again on a press', async () => {
    const server = servers.get('one')!;
    server.installed = [AgentKind.Claude];
    server.brokenInstaller = true;
    login.word = 'ready';
    connect('one');
    await settled('one');
    expect(rows('one').agents).toMatchObject({
      state: 'failed',
      note: expect.stringContaining(
        'was not installed: no room on the disk',
      ) as string,
      actions: [{ kind: 'retry' }],
    });
    expect(rows('one').claude!.state).toBe('done');
    expect(rows('one')[AgentKind.Grok]!.signIn).toMatchObject({
      standing: 'absent',
      problem: expect.stringContaining('no room on the disk') as string,
    });
    server.brokenInstaller = false;
    setup.press('one', { row: 'agents', kind: 'retry' });
    await vi.waitFor(() => expect(rows('one').agents!.state).toBe('done'));
    expect(server.given).toBe(1);
    expect(server.installs).toEqual([AgentKind.Grok, AgentKind.Grok]);
  });

  it('goes on where it was cut off, once the server answers again', async () => {
    const server = servers.get('one')!;
    login.word = 'ready';
    connect('one');
    server.silent = true;
    await settled('one');
    connect('one');
    expect(rows('one').agents!.state).not.toBe('done');
    server.silent = false;
    connect('one');
    await vi.waitFor(() => expect(rows('one').claude!.state).toBe('done'));
    expect(server.given).toBe(1);
  });

  it('signs in on one server through the browser of this Mac', async () => {
    connect('one');
    await settled('one');
    browser.mockImplementation(async () => {
      void fetch('http://127.0.0.1:45917/callback?code=c1&state=s1');
    });
    setup.press('one', { row: 'claude', kind: 'sign-in' });
    await vi.waitFor(() => expect(rows('one').claude!.state).toBe('done'));
    expect(browser).toHaveBeenCalledWith(
      expect.stringMatching(/^http:\/\/127\.0\.0\.1:45917\/start\/\w+$/),
    );
    expect(servers.get('one')!.signIn.returned).toBe('code=c1&state=s1');
    expect(login.asked).toBe(0);
  });

  it('says why a sign-in of its own was lost beside the one that still works', async () => {
    const server = servers.get('one')!;
    login.word = 'word-1';
    server.signIn.deaf = true;
    connect('one');
    await vi.waitFor(() => expect(rows('one').claude!.state).toBe('done'));
    await settled('one');
    browser.mockImplementation(async () => {
      void fetch('http://127.0.0.1:45917/callback?code=c1');
    });
    setup.press('one', { row: 'claude', kind: 'sign-in' });
    await vi.waitFor(() =>
      expect(rows('one').claude).toMatchObject({
        state: 'done',
        note: 'The sign-in there did not take the answer.',
        actions: [{ kind: 'sign-in' }],
      }),
    );
  });

  it('opens nothing a server names but a page of that vendor', async () => {
    const server = servers.get('one')!;
    connect('one');
    await settled('one');
    for (const url of ['https://other.test/own', 'file:///Applications']) {
      server.signIn.url = url;
      server.cancelled = false;
      setup.press('one', { row: 'claude', kind: 'sign-in' });
      await vi.waitFor(() => expect(server.cancelled).toBe(true));
      await vi.waitFor(() =>
        expect(rows('one').claude).toMatchObject({
          state: 'needs-you',
          note: expect.stringContaining('nothing was opened') as string,
          page: null,
        }),
      );
      await settled('one');
    }
    expect(browser).not.toHaveBeenCalled();
  });

  it('opens the page a CLI comes up with later too, and waits for the browser there', async () => {
    const server = servers.get('one')!;
    connect('one');
    await settled('one');
    setup.press('one', { row: 'claude', kind: 'sign-in' });
    await vi.waitFor(() => expect(browser).toHaveBeenCalledTimes(1));
    browser.mockImplementation(async (own) => {
      const { headers } = await fetch(own, { redirect: 'manual' });
      expect(headers.get('location')).toBe('https://vendor.test/late');
      void fetch('http://[::1]:45917/callback?code=late');
    });
    server.signIn.url = 'https://vendor.test/late';
    await vi.waitFor(() => expect(rows('one').claude!.state).toBe('done'));
    expect(server.signIn.returned).toBe('code=late');
  });

  it('takes the code a page shows to the CLI that asks for one', async () => {
    const server = servers.get('one')!;
    server.signIn.status = 'needs_code';
    connect('one');
    await settled('one');
    const code = { row: 'claude', code: 'c0de' };
    await expect(setup.giveCode('one', code)).rejects.toThrow('no code now');
    setup.press('one', { row: 'claude', kind: 'sign-in' });
    await vi.waitFor(() => expect(rows('one').claude!.asksCode).toBe(true));
    await setup.giveCode('one', code);
    await vi.waitFor(() => expect(rows('one').claude!.state).toBe('done'));
    expect(server.signIn.code).toBe('c0de');
    expect(rows('one').claude!.asksCode).toBe(false);
  });

  it('believes the CLI, not the browser that came back: neither says it worked when it did not', async () => {
    const server = servers.get('one')!;
    server.signIn.ends = 'failed';
    connect('one');
    await settled('one');
    let said = '';
    browser.mockImplementation(async () => {
      void fetch('http://127.0.0.1:45917/callback?code=bad')
        .then((page) => page.text())
        .then((text) => {
          said = text;
        });
    });
    setup.press('one', { row: 'claude', kind: 'sign-in' });
    await vi.waitFor(() =>
      expect(rows('one').claude!.note).toBe('The code was refused.'),
    );
    await vi.waitFor(() => expect(said).toContain('Not signed in'));
  });

  it('names the CLI and the way on when it ends a sign-in without a word', async () => {
    const { signIn } = servers.get('one')!;
    connect('one');
    await settled('one');
    signIn.status = 'failed';
    signIn.says = null;
    setup.press('one', { row: 'claude', kind: 'sign-in' });
    await vi.waitFor(() =>
      expect(rows('one').claude!.note).toBe(
        'claude ended the sign-in on the server and did not say why. Try again.',
      ),
    );
  });

  it('stands as before the press once the user stops a CLI that waits for a page it opened itself', async () => {
    login.opensItself = true;
    connect('one');
    await settled('one');
    const before = rows('one').claude;
    setup.press('one', { row: 'claude', kind: 'grant' });
    expect(standing('one', 'claude')).toBe('opening');
    await vi.waitFor(() =>
      expect(rows('one').claude).toMatchObject({
        note: 'Waiting for your browser',
        page: null,
        actions: [{ kind: 'cancel' }],
      }),
    );
    setup.press('one', { row: 'claude', kind: 'cancel' });
    await vi.waitFor(() => expect(rows('one').claude).toEqual(before));
    await settled('one');
    expect(rows('one').claude).toEqual(before);
  });

  it('does not keep a server waiting for another one’s sign-in once the user gave it up there', async () => {
    login.opensItself = true;
    connect('one', 'two');
    await Promise.all([settled('one'), settled('two')]);
    setup.press('one', { row: 'claude', kind: 'grant' });
    await vi.waitFor(() => expect(standing('one', 'claude')).toBe('browser'));
    setup.press('two', { row: 'claude', kind: 'grant' });
    setup.press('two', { row: 'claude', kind: 'cancel' });
    await vi.waitFor(() => expect(standing('two', 'claude')).toBe('off'));
    expect(standing('one', 'claude')).toBe('browser');
  });

  it('waits on when no browser opened, and takes the sign-in made by the link', async () => {
    connect('one');
    await settled('one');
    browser.mockRejectedValue(new Error('no browser'));
    setup.press('one', { row: AgentKind.Grok, kind: 'sign-in' });
    await vi.waitFor(() =>
      expect(standing('one', AgentKind.Grok)).toBe('unopened'),
    );
    const { page, state } = rows('one')[AgentKind.Grok]!;
    expect(state).toBe('working');
    servers.get('one')!.other = 'own';
    await fetch(page!, { redirect: 'manual' });
    void fetch('http://127.0.0.1:45917/callback?code=c1');
    await vi.waitFor(() => expect(standing('one', AgentKind.Grok)).toBe('in'));
  });

  it('signs in to two agents at once, and stopping one leaves the other', async () => {
    login.opensItself = true;
    connect('one');
    await settled('one');
    setup.press('one', { row: 'claude', kind: 'grant' });
    setup.press('one', { row: AgentKind.Grok, kind: 'sign-in' });
    await vi.waitFor(() => {
      expect(standing('one', 'claude')).toBe('browser');
      expect(standing('one', AgentKind.Grok)).toBe('browser');
    });
    setup.press('one', { row: 'claude', kind: 'cancel' });
    await vi.waitFor(() => expect(standing('one', 'claude')).toBe('off'));
    expect(standing('one', AgentKind.Grok)).toBe('browser');
  });

  it('asks the user for a sign-in that ended, never for one there never was, and stops once they leave it', async () => {
    const server = servers.get('one')!;
    server.other = 'own';
    connect('one');
    await settled('one');
    expect(standing('one', 'claude')).toBe('off');
    expect(standing('one', AgentKind.Grok)).toBe('in');
    server.other = 'missing';
    setup.press('one', { row: 'agents', kind: 'retry' });
    await vi.waitFor(() =>
      expect(standing('one', AgentKind.Grok)).toBe('ended'),
    );
    setup.press('one', { row: AgentKind.Grok, kind: 'leave' });
    expect(standing('one', AgentKind.Grok)).toBe('off');
    await settled('one');
    expect(standing('one', AgentKind.Grok)).toBe('off');
    await seen.settled();
    expect(new SeenSignIns().of('one', AgentKind.Grok)).toBe('left');
  });

  it('refuses a press while the server is silent, so that it does not go unanswered', async () => {
    connect('one');
    await settled('one');
    servers.get('one')!.silent = true;
    connect('one');
    expect(() => setup.press('one', { row: 'claude', kind: 'grant' })).toThrow(
      'does not answer',
    );
  });

  it('stops waiting for the browser when the user gives up', async () => {
    connect('one');
    await settled('one');
    setup.press('one', { row: 'claude', kind: 'sign-in' });
    await vi.waitFor(() => expect(rows('one').claude!.page).not.toBeNull());
    setup.press('one', { row: 'claude', kind: 'cancel' });
    await vi.waitFor(() =>
      expect(rows('one').claude).toMatchObject({
        state: 'needs-you',
        page: null,
      }),
    );
  });

  it('keeps saying why a sign-in did not come about until it is tried again', async () => {
    connect('one');
    await settled('one');
    const before = servers.get('one')!.looks;
    login.fails = 'The sign-in was not finished.';
    setup.press('one', { row: 'claude', kind: 'grant' });
    await vi.waitFor(() =>
      expect(rows('one')['claude']!.note).toBe('The sign-in was not finished.'),
    );
    const server = servers.get('one')!;
    await vi.waitFor(() => expect(server.looks).toBeGreaterThan(before));
    await settled('one');
    expect(rows('one')['claude']).toMatchObject({
      state: 'needs-you',
      note: 'The sign-in was not finished.',
    });
    login.fails = null;
    setup.press('one', { row: 'claude', kind: 'grant' });
    await vi.waitFor(() => expect(rows('one')['claude']!.state).toBe('done'));
  });

  it.each([
    [
      'another step is tried again',
      () => setup.press('one', { row: 'agents', kind: 'retry' }),
    ],
    [
      'the server is back after a silence',
      async () => {
        const server = servers.get('one')!;
        server.silent = true;
        setup.press('one', { row: 'agents', kind: 'retry' });
        await settled('one');
        connect('one');
        server.silent = false;
        connect('one');
      },
    ],
  ])(
    'keeps the reason of a sign-in when %s, until that one is tried again',
    async (_when, elsewhere) => {
      const server = servers.get('one')!;
      connect('one');
      await settled('one');
      login.fails = 'The sign-in was not finished.';
      setup.press('one', { row: 'claude', kind: 'grant' });
      const failed = {
        state: 'needs-you',
        note: 'The sign-in was not finished.',
        signIn: { standing: 'off', problem: 'The sign-in was not finished.' },
      };
      await vi.waitFor(() => expect(rows('one').claude).toMatchObject(failed));
      await settled('one');

      const { looks } = server;
      await elsewhere();
      await vi.waitFor(() => expect(server.looks).toBeGreaterThan(looks));
      await settled('one');
      expect(rows('one').claude).toMatchObject(failed);

      login.fails = 'The browser was closed.';
      setup.press('one', { row: 'claude', kind: 'grant' });
      await vi.waitFor(() =>
        expect(rows('one').claude!.note).toBe('The browser was closed.'),
      );
    },
  );

  describe('begun in a chat there', () => {
    const { Claude, Grok } = AgentKind;
    const begin = (runId = 'run-1') =>
      setup.signInForChat('one', Claude, runId);
    const begun = () => rows('one').claude!.signIn!.inChat!;

    beforeEach(async () => {
      connect('one');
      await settled('one');
    });

    it('signs in by a page any device can open and the code it shows, with no browser of this Mac', async () => {
      const server = servers.get('one')!;
      server.signIn.status = 'needs_code';
      begin();
      await vi.waitFor(() =>
        expect(rows('one').claude).toMatchObject({
          asksCode: true,
          page: 'https://vendor.test/own',
          note: 'Open the page, sign in, then paste the code it shows.',
          actions: [{ kind: 'cancel' }],
        }),
      );

      await setup.giveCodeForChat('one', Claude, begun(), 'c0de');

      await vi.waitFor(() => expect(rows('one').claude!.state).toBe('done'));
      expect(server.signIn.code).toBe('c0de');
      expect(browser).not.toHaveBeenCalled();
      expect(begun()).toBeNull();
    });

    it('says the code to type on the page, and stands as before once stopped', async () => {
      const server = servers.get('one')!;
      server.signIn.says = 'Type this code on the page: AB12-CD34';
      const before = rows('one').claude;
      begin();
      await vi.waitFor(() =>
        expect(rows('one').claude!.note).toBe(
          'Type this code on the page: AB12-CD34',
        ),
      );
      setup.cancelForChat('one', Claude, begun());
      await vi.waitFor(() => expect(rows('one').claude).toEqual(before));
      expect(server.cancelled).toBe(true);
    });

    it('is led to no page but the vendor’s', async () => {
      servers.get('one')!.signIn.url = 'https://other.test/own';
      begin();
      await vi.waitFor(() =>
        expect(rows('one').claude!.note).toContain('not of this sign-in'),
      );
      expect(rows('one').claude!.page).toBeNull();
    });

    it.each([
      ['another chat', () => begin('run-2')],
      ['the Mac', () => setup.press('one', { row: 'claude', kind: 'sign-in' })],
      [
        'the same chat, before this one',
        async () => {
          begin();
          await vi.waitFor(() => expect(begun()).not.toBeNull());
          const { id } = begun();
          setup.cancelForChat('one', Claude, begun());
          await vi.waitFor(() => expect(begun()).toBeNull());
          begin();
          return id;
        },
      ],
    ])(
      'neither ends nor gives a code to the one begun by %s',
      async (_who, start) => {
        const server = servers.get('one')!;
        server.signIn.status = 'needs_code';
        const earlier = await start();
        await vi.waitFor(() => expect(rows('one').claude!.asksCode).toBe(true));
        server.cancelled = false;
        const mine = {
          id: earlier ?? begun()?.id ?? randomUUID(),
          runId: 'run-1',
        };

        expect(() => begin()).toThrow('under way');
        expect(() => setup.cancelForChat('one', Claude, mine)).toThrow(
          'not begun in this chat',
        );
        await expect(
          setup.giveCodeForChat('one', Claude, mine, 'c0de'),
        ).rejects.toThrow('not begun in this chat');
        expect(rows('one').claude!.asksCode).toBe(true);
        expect(server).toMatchObject({
          cancelled: false,
          signIn: { code: null },
        });

        setup.press('one', { row: 'claude', kind: 'cancel' });
        await vi.waitFor(() => expect(server.cancelled).toBe(true));
      },
    );

    it('has no step of the setup gone over again', async () => {
      const server = servers.get('one')!;
      server.installed = [];
      server.installs.length = 0;
      sync.again.mockClear();
      begin();
      await vi.waitFor(() => expect(begun()).not.toBeNull());
      setup.cancelForChat('one', Claude, begun());
      setup.signInForChat('one', Grok, 'run-1');
      await settled('one');

      expect(server.installs).toEqual([]);
      expect(sync.again).not.toHaveBeenCalled();
    });
  });

  it('asks nothing more of a machine taken out of the list, and nothing to be erased', async () => {
    login.word = 'ready';
    connect('one', 'two');
    await Promise.all([settled('one'), settled('two')]);
    const { looks } = servers.get('one')!;
    connect('two');
    setup.press('two', { row: 'agents', kind: 'retry' });
    await settled('two');
    expect(servers.get('one')).toMatchObject({ looks, held: 'ready' });
  });

  it('gives nothing to a machine taken out while the user was in the browser, and ends what was made for it', async () => {
    connect('one');
    await settled('one');
    browser.mockImplementation(async () => {
      connect();
    });
    setup.press('one', { row: 'claude', kind: 'grant' });
    await vi.waitFor(() => expect(login.discarded).toEqual(['word-1']));
    expect(servers.get('one')).toMatchObject({ given: 0, held: null });
  });

  it('leaves a server alone that its owner signed in to while the user was in the browser', async () => {
    connect('one');
    await settled('one');
    browser.mockImplementation(async () => {
      servers.get('one')!.standing = 'own';
    });
    setup.press('one', { row: 'claude', kind: 'grant' });
    await vi.waitFor(() =>
      expect(rows('one').claude).toMatchObject({
        state: 'done',
        note: 'Signed in on this server.',
      }),
    );
    expect(servers.get('one')!.held).toBeNull();
    expect(login.discarded).toEqual(['word-1']);
  });

  it('ends nothing a server may hold though its answer was lost', async () => {
    connect('one');
    await settled('one');
    const server = servers.get('one')!;
    server.losesAnswers = true;
    setup.press('one', { row: 'claude', kind: 'grant' });
    await vi.waitFor(() => expect(server.held).toBe('word-1'));
    await vi.waitFor(() => expect(rows('one').claude!.state).toBe('done'));
    expect(login.discarded).toEqual([]);
  });

  it('names no agent: a new one brings its sign-in in its own adapter', () => {
    for (const file of [
      'machine-setup.service.ts',
      'machine-logins.service.ts',
    ]) {
      expect(readFileSync(join(__dirname, file), 'utf8')).not.toMatch(
        /claude|codex|cursor|grok|AgentKind\.\w/i,
      );
    }
  });
});
