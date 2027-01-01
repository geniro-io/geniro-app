import { randomUUID } from 'node:crypto';

import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConflictException, NotFoundException } from '@packages/common';

import { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { ProfileIdentityService } from '../../agents/services/profile-identity.service';
import { SYSTEM_LOCALE_ENV } from '../../agents/utils/child-locale';
import { isInstalled } from '../../agents/utils/installed-agent';
import { type LoginSession, LoginSessionSchema } from '../../auth/auth.types';
import {
  type CodeSignInSession,
  CodeSignInSessionSchema,
} from '../../code-accounts/code-accounts.types';
import {
  MachineSync,
  type SyncLine,
} from '../../machine-sync/services/machine-sync.service';
import {
  type HostStand,
  type LoginBlock,
  type LoginOffer,
  type MachineLogin,
  type MachineRef,
  type SignInAsk,
} from '../../machines/adapters/machine-login';
import {
  MachineAnswerLost,
  MachineClient,
  MachineRefusal,
} from '../../machines/services/machine-client.service';
import {
  MachineLinks,
  type OpenLink,
} from '../../machines/services/machine-links.service';
import {
  awaitBrowserReturn,
  type BrowserReturn,
} from '../../machines/utils/browser-return';
import { vendorPage } from '../../machines/utils/sign-in-page';
import {
  mayInstallAgents,
  signInHosts,
} from '../../machines/utils/stand-vendors';
import type { AgentKind } from '../../runs/runs.types';
import {
  type ChatSignIn,
  type LoginsThere,
  LoginsThereSchema,
  type MachineSetups,
  type SetupAction,
  type SetupCode,
  type SetupPress,
  type SetupRow,
  type SetupSignIn,
  type SignInHost,
  type SignInStanding,
} from '../machine-setup.types';
import {
  type KnownLogin,
  MachineLogins,
  OWN_SIGN_IN_CODE,
} from './machine-logins.service';
import { SeenSignIns } from './seen-sign-ins.service';

export const PAGE_OPENER = Symbol('PAGE_OPENER');
/** Opens a page in the browser of this Mac. */
export type PageOpener = (url: string) => Promise<void>;

/** Channels of a machine's main process. TWIN: `IPC` in `apps/ui/src/shared/contracts.ts`. */
const DETECT_CHANNEL = 'geniro:detectClis';
const INSTALL_CHANNEL = 'geniro:installCli';
/** TWIN: `GIT_IDENTITY_CHANNEL` in `apps/ui/src/shared/machines.ts`. */
const GIT_CHANNEL = 'geniro:adoptGitIdentity';

const LOOK_AGAIN_MS = 60_000;
const INSTALL_TIMEOUT_MS = 11 * 60_000;
const SIGN_IN_TIMEOUT_MS = 5 * 60_000;
/** How long GitLab takes a one-time code. */
const HOST_CODE_MINUTES = 5;
/** Each longer than the gateway there waits for the same: `DAEMON_RESPONSE_TIMEOUTS` in `apps/ui/src/main/remote/daemon-proxy.ts`. */
const GIVE_TIMEOUT_MS = 125_000;
const EQUIP_TIMEOUT_MS = 8.5 * 60_000;
const SIGN_IN_POLL_MS = 1_000;
/** A CLI that keeps no usable word of its page is given up on. */
const START_TIMEOUT_MS = 25_000;
/** What the CLI of a host is put there under. */
const INSTALLING = 'Installing glab';
/** A year's token is offered anew this long before its end. */
const RENEW_BEFORE_MS = 30 * 24 * 60 * 60_000;

const AGENTS_ROW = 'agents';
const AGENTS_TITLE = 'Agent CLIs';
const OWNER_ROW = 'owner';
const OWNER_TITLE = 'Git name and time zone';
/** Asks for both, so the command is pasted as it stands. */
const SET_GIT_IDENTITY =
  'printf "Name: "; read -r name; printf "Email: "; read -r email; git config --global user.name "$name" && git config --global user.email "$email"';
const RETRY: SetupAction = { kind: 'retry', label: 'Try again' };
const CANCEL: SetupAction = { kind: 'cancel', label: 'Cancel' };
const SIGN_IN: SetupAction = { kind: 'sign-in', label: 'Sign in' };
/** The same beside the sign-in that serves every machine, told apart from it. */
const SIGN_IN_THERE: SetupAction = {
  kind: 'sign-in',
  label: 'This server only',
};
const RENEW: SetupAction = { kind: 'grant', label: 'Renew' };

type RowLook = Partial<SetupRow> & Pick<SetupRow, 'state'>;
type SignInLook = Partial<SetupSignIn> & Pick<SetupSignIn, 'standing'>;

/** The user pressed Cancel. */
class GivenUpError extends Error {}

type SharedLogin = KnownLogin & { login: MachineLogin<unknown> };

interface Setup {
  rows: Map<string, SetupRow>;
  running: Promise<void> | null;
  /** Asked for while it ran. */
  again: 'all' | 'logins' | null;
  /** The browser waits under way, by row. */
  waits: Map<string, AbortController>;
  /** What takes the code of the page to the CLI there, by row, while it is asked for. */
  codes: Map<string, (code: string) => Promise<void>>;
  /** Why a sign-in did not come about, by row or by `partOf` it, until the next press. */
  problems: Map<string, string>;
  /** What this Mac has and could not hand over, by the same: tried again on a press, not each minute. */
  stuck: Set<string>;
  /** Why a CLI is not there, by its kind. */
  notInstalled: Map<AgentKind, string>;
  /** The connection its steps were last taken over. */
  session: string | null;
}

/**
 * Makes each machine of the user's ready for their chats: the agent apps of
 * this Mac, the name git signs with, the clock and the language, the sign-ins.
 * It knows the order and no agent by name. What stands on the machine is asked
 * each time, so nothing is done twice and an interrupted setup goes on.
 */
@Injectable()
export class MachineSetup implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MachineSetup.name);
  private readonly setups = new Map<string, Setup>();
  private readonly listeners = new Set<() => void>();
  /** One machine at a time asks for a sign-in: the first answer serves the rest. */
  private readonly turns = new Map<string, Promise<unknown>>();
  private readonly stops: (() => void)[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly links: MachineLinks,
    private readonly client: MachineClient,
    private readonly logins: MachineLogins,
    private readonly adapters: AgentAdapterRegistry,
    private readonly sync: MachineSync,
    @Inject(PAGE_OPENER) private readonly openPage: PageOpener,
    private readonly profile: ProfileIdentityService,
    private readonly seen: SeenSignIns,
  ) {}

  onApplicationBootstrap(): void {
    this.stops.push(
      this.links.onChanged(() => this.linksChanged()),
      this.sync.onChanged(() => this.announce()),
    );
    this.timer = setInterval(() => this.lookAgain(), LOOK_AGAIN_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    for (const stop of this.stops) {
      stop();
    }
    if (this.timer !== null) {
      clearInterval(this.timer);
    }
    for (const setup of this.setups.values()) {
      endWaits(setup);
    }
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  read(): MachineSetups {
    const known = this.logins.all();
    return {
      vendors: known.flatMap(({ login }) =>
        login === null ? [] : [{ id: login.id, ...login.vendor }],
      ),
      unrevoked: known.flatMap(({ login }) => login?.unrevoked() ?? []),
      machines: this.links.all().map(({ id }) => {
        const setup = this.setups.get(id);
        const lines = this.sync.linesOf(id);
        const rowsOf = (ids: string[]) =>
          ids.flatMap((row) => setup?.rows.get(row) ?? []);
        return {
          machineId: id,
          running:
            (setup?.running ?? null) !== null ||
            lines.some(({ state }) => state === 'working'),
          rows: [
            ...rowsOf([AGENTS_ROW, OWNER_ROW]),
            ...lines.map(rowOfLine),
            ...rowsOf(known.map(idOf)),
          ],
        };
      }),
    };
  }

  press(machineId: string, { row, kind, host }: SetupPress): void {
    const link = this.links.open(machineId);
    if (link === null && kind !== 'cancel' && kind !== 'leave') {
      throw machineSilent();
    }
    if (this.sync.linesOf(machineId).some(({ id }) => id === row)) {
      void this.sync.again(machineId);
      return;
    }
    const setup = this.setups.get(machineId);
    const shown = setup?.rows.get(row);
    if (setup === undefined || shown === undefined) {
      throw rowUnknown();
    }
    if (kind === 'cancel') {
      giveUp(setup, row);
      return;
    }
    if (kind === 'leave') {
      this.leave(machineId, setup, shown);
      return;
    }
    dropOf(row, setup.stuck);
    if (kind === 'retry') {
      if (link !== null) {
        this.logins
          .all()
          .find((login) => idOf(login) === row)
          ?.login?.tryAgain(refOf(link));
      }
      dropOf(row, setup.problems);
      this.show(setup, {
        ...shown,
        state: 'working',
        note: null,
        fix: null,
        actions: [],
        signIn: shown.signIn && {
          ...shown.signIn,
          standing: shown.signIn.standing === 'absent' ? 'waits' : 'giving',
          problem: null,
        },
      });
      this.start(machineId, 'all');
      return;
    }
    const known = this.logins.all().find((login) => idOf(login) === row);
    if (known === undefined || link === null) {
      return;
    }
    void (kind === 'grant'
      ? this.signInHere(link, setup, known)
      : host === undefined
        ? this.signInThere(link, setup, known)
        : this.signInByCode(link, setup, known, host));
  }

  /**
   * Signs an agent in on that machine alone, for a chat there. The browser is
   * that of whoever pressed in the chat, on any device of the user's, so no
   * page of this Mac's loopback is in it.
   */
  signInForChat(machineId: string, agent: AgentKind, runId: string): void {
    const link = this.links.open(machineId);
    if (link === null) {
      throw machineSilent();
    }
    const setup = this.setups.get(machineId);
    const known = this.loginOf(agent);
    if (setup === undefined || !setup.rows.has(idOf(known))) {
      throw rowUnknown();
    }
    if (setup.waits.has(idOf(known))) {
      throw new ConflictException(
        'SIGN_IN_UNDER_WAY',
        'A sign-in of this agent is under way there already.',
      );
    }
    setup.stuck.delete(idOf(known));
    void this.signInThere(link, setup, known, { id: randomUUID(), runId });
  }

  cancelForChat(machineId: string, agent: AgentKind, begun: ChatSignIn): void {
    giveUp(this.begunInChat(machineId, agent, begun), this.rowIdOf(agent));
  }

  async giveCodeForChat(
    machineId: string,
    agent: AgentKind,
    begun: ChatSignIn,
    code: string,
  ): Promise<void> {
    this.begunInChat(machineId, agent, begun);
    await this.giveCode(machineId, { row: this.rowIdOf(agent), code });
  }

  /** A chat ends, or gives a code to, the very sign-in it began and no other. */
  private begunInChat(
    machineId: string,
    agent: AgentKind,
    { id, runId }: ChatSignIn,
  ): Setup {
    const setup = this.setups.get(machineId);
    const begun = setup?.rows.get(this.rowIdOf(agent))?.signIn?.inChat;
    if (setup === undefined || begun?.id !== id || begun.runId !== runId) {
      throw new ConflictException(
        'SIGN_IN_NOT_OF_CHAT',
        'This sign-in is over, or was not begun in this chat.',
      );
    }
    return setup;
  }

  private loginOf(agent: AgentKind): KnownLogin {
    const known = this.logins.all().find((login) => login.agent === agent);
    if (known === undefined) {
      throw rowUnknown();
    }
    return known;
  }

  private rowIdOf(agent: AgentKind): string {
    return idOf(this.loginOf(agent));
  }

  /** The user goes without this sign-in: it asks nothing more of them. */
  private leave(machineId: string, setup: Setup, shown: SetupRow): void {
    const { id, signIn } = shown;
    if (signIn === null || setup.waits.has(id)) {
      return;
    }
    if (signIn.standing === 'ended') {
      this.seen.note(machineId, id, 'left');
    }
    dropOf(id, setup.problems);
    this.show(setup, {
      ...shown,
      note: null,
      signIn: {
        ...signIn,
        standing: signIn.standing === 'ended' ? 'off' : signIn.standing,
        problem: null,
      },
    });
    this.start(machineId, 'logins');
  }

  async giveCode(machineId: string, { row, code }: SetupCode): Promise<void> {
    const take = this.setups.get(machineId)?.codes.get(row);
    if (take === undefined) {
      throw new ConflictException(
        'SETUP_CODE_NOT_ASKED',
        'This sign-in asks for no code now.',
      );
    }
    await take(code);
  }

  private linksChanged(): void {
    const known = new Set(this.links.all().map(({ id }) => id));
    for (const [id, setup] of this.setups) {
      if (!known.has(id)) {
        endWaits(setup);
        this.setups.delete(id);
        this.seen.forget(id);
      }
    }
    this.tidyLogins();
    for (const id of known) {
      const link = this.links.open(id);
      const setup = this.setups.get(id);
      const named =
        this.links.gitIdentity() !== null &&
        setup?.rows.get(OWNER_ROW)?.state === 'needs-you';
      if (link !== null && (named || setup?.session !== link.session)) {
        this.start(id, 'all');
      }
    }
  }

  /** What was made for a machine ends with it, whether or not that machine answers. */
  private tidyLogins(): void {
    for (const { login } of this.logins.all()) {
      login
        ?.tidy((machineId) => this.links.isRemoved(machineId))
        .then(() => this.announce())
        .catch((error: unknown) =>
          this.logger.warn(
            `what was made for ${login.id} was not gone through: ${wordsOf(error)}`,
          ),
        );
    }
  }

  private lookAgain(): void {
    this.tidyLogins();
    for (const { id } of this.links.all()) {
      if (this.links.open(id) !== null) {
        this.start(id, 'logins');
      }
    }
  }

  private start(machineId: string, what: 'all' | 'logins'): void {
    const link = this.links.open(machineId);
    if (link === null) {
      return;
    }
    const setup: Setup = this.setups.get(machineId) ?? {
      rows: new Map(),
      running: null,
      again: null,
      waits: new Map(),
      codes: new Map(),
      problems: new Map(),
      stuck: new Set(),
      notInstalled: new Map(),
      session: null,
    };
    this.setups.set(machineId, setup);
    if (setup.running !== null) {
      setup.again = setup.again === 'all' ? 'all' : what;
      return;
    }
    if (what === 'all') {
      if (setup.session !== link.session) {
        setup.stuck.clear();
      }
      setup.session = link.session;
    }
    setup.running = this.run(link, setup, what)
      .catch((error: unknown) => {
        // The next connection goes on from here.
        setup.session = null;
        this.logger.warn(`setting a machine up stopped: ${wordsOf(error)}`);
        const silent = this.links.open(machineId) === null;
        for (const row of [...setup.rows.values()]) {
          // A browser waited for says itself how that ended.
          if (row.state === 'working' && !setup.waits.has(row.id)) {
            this.show(setup, {
              ...row,
              page: null,
              ...(silent
                ? { state: 'waiting', note: null, actions: [] }
                : { state: 'failed', note: wordsOf(error), actions: [RETRY] }),
              signIn: row.signIn && {
                ...row.signIn,
                standing: silent ? 'waits' : 'off',
                problem: silent ? null : wordsOf(error),
              },
            });
          }
        }
      })
      .finally(() => {
        const { again } = setup;
        setup.running = null;
        setup.again = null;
        this.announce();
        if (again !== null && this.setups.get(machineId) === setup) {
          this.start(machineId, again);
        }
      });
    this.announce();
  }

  private async run(
    link: OpenLink,
    setup: Setup,
    what: 'all' | 'logins',
  ): Promise<void> {
    if (what === 'all') {
      this.lineUp(setup);
      await this.agentApps(link, setup);
      await this.owner(link, setup);
    }
    const there = await this.ask(link);
    if (what === 'all') {
      for (const { id, standing } of there.logins) {
        if (standing === 'own' || standing === 'held') {
          setup.problems.delete(id);
        }
      }
    }
    this.links.setAgents(link.id, there.agents);
    const isThere = ({ agent }: KnownLogin): boolean =>
      agent === null || there.agents.includes(agent);
    const wanted = this.wanted();
    const known = this.logins.all().filter(isThere);
    for (const login of wanted.filter((one) => !isThere(one))) {
      this.showAbsent(setup, login);
    }
    for (const [id] of setup.rows) {
      const gone =
        id !== AGENTS_ROW &&
        id !== OWNER_ROW &&
        ![...known, ...wanted].some((login) => idOf(login) === id);
      if (gone && !setup.waits.has(id)) {
        setup.rows.delete(id);
      }
    }
    await Promise.all(
      known.map((login) => this.signIn(link, setup, login, there)),
    );
  }

  /** Every step stands in the list from the start, so its length says how much there is. */
  private lineUp(setup: Setup): void {
    const add = (
      row: Partial<SetupRow> & Pick<SetupRow, 'id' | 'title' | 'state'>,
    ): void => {
      if (!setup.rows.has(row.id)) {
        this.show(setup, row);
      }
    };
    add({ id: AGENTS_ROW, title: AGENTS_TITLE, state: 'waiting' });
    add({ id: OWNER_ROW, title: OWNER_TITLE, state: 'waiting' });
    for (const known of this.wanted()) {
      const waits = (): void =>
        add(this.rowOf(known, { state: 'waiting' }, { standing: 'waits' }));
      const isOnMac = known.login?.isOnMac?.();
      if (isOnMac === undefined) {
        waits();
      } else {
        // Not waited for: a host that is silent may take a minute to say so.
        void isOnMac.then(
          (isOn) => (isOn ? waits() : undefined),
          () => undefined,
        );
      }
    }
  }

  /** The sign-ins of the agents this Mac has. */
  private wanted(): KnownLogin[] {
    return this.logins
      .all()
      .filter(({ agent }) => agent === null || isInstalled(agent));
  }

  private showAbsent(setup: Setup, known: KnownLogin): void {
    const why =
      (known.agent && setup.notInstalled.get(known.agent)) ??
      `The CLI of ${titleOf(known)} is not on this server.`;
    this.show(
      setup,
      this.rowOf(
        known,
        { state: 'failed', note: why, actions: [RETRY] },
        { standing: 'absent', problem: why },
      ),
    );
  }

  /** What stood done is looked at again without a word: a reconnect sets nothing up anew. */
  private showBegun(setup: Setup, id: string, title: string): void {
    if (setup.rows.get(id)?.state !== 'done') {
      this.show(setup, { id, title, state: 'working' });
    }
  }

  private async agentApps(link: OpenLink, setup: Setup): Promise<void> {
    const wanted = [...this.adapters.all().keys()].filter(isInstalled);
    const title = AGENTS_TITLE;
    this.showBegun(setup, AGENTS_ROW, title);
    setup.notInstalled.clear();
    const found = await this.detect(link);
    const missing = mayInstallAgents()
      ? wanted.filter((kind) => !found.includes(kind))
      : [];
    for (const kind of missing) {
      const name = this.nameOf(kind);
      this.show(setup, {
        id: AGENTS_ROW,
        title,
        state: 'working',
        note: `Installing ${name}`,
      });
      const done = (await this.client.call(link, INSTALL_CHANNEL, [kind], {
        guest: false,
        timeoutMs: INSTALL_TIMEOUT_MS,
      })) as { ok?: unknown; reason?: unknown } | null;
      if (done?.ok !== true) {
        setup.notInstalled.set(
          kind,
          `${name} was not installed: ${String(done?.reason ?? 'no reason was given')}`,
        );
      }
    }
    if (missing.length > 0) {
      await this.detect(link);
      void this.sync.again(link.id);
    }
    this.show(
      setup,
      setup.notInstalled.size > 0
        ? {
            id: AGENTS_ROW,
            title,
            state: 'failed',
            note: `${[...setup.notInstalled.values()].join('. ')}.`,
            actions: [RETRY],
          }
        : {
            id: AGENTS_ROW,
            title,
            state: 'done',
            note: wanted.map((kind) => this.nameOf(kind)).join(', ') || null,
          },
    );
  }

  /** The machine reads its CLIs anew, and tells its own daemon which are signed in. */
  private async detect(link: OpenLink): Promise<AgentKind[]> {
    const found = (await this.client.call(link, DETECT_CHANNEL, [{}], {
      guest: false,
      timeoutMs: INSTALL_TIMEOUT_MS,
    })) as { kind: AgentKind; path?: unknown }[] | null;
    return (found ?? [])
      .filter(({ path }) => typeof path === 'string')
      .map(({ kind }) => kind);
  }

  private async owner(link: OpenLink, setup: Setup): Promise<void> {
    const title = OWNER_TITLE;
    this.showBegun(setup, OWNER_ROW, title);
    try {
      await this.client.json(link, {
        method: 'PUT',
        path: '/v1/machine-intake/clock',
        body: {
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          locale: process.env[SYSTEM_LOCALE_ENV] ?? null,
        },
        guest: false,
      });
      const signs = await this.client.call(
        link,
        GIT_CHANNEL,
        [this.links.gitIdentity()],
        { guest: false },
      );
      this.show(
        setup,
        signs !== true
          ? {
              id: OWNER_ROW,
              title,
              state: 'needs-you',
              note: 'Git has no name and email. Set them on this Mac: the server gets them within a minute.',
              fix: SET_GIT_IDENTITY,
              actions: [RETRY],
            }
          : { id: OWNER_ROW, title, state: 'done' },
      );
    } catch (error) {
      this.requireOpen(link, error);
      this.show(setup, {
        id: OWNER_ROW,
        title,
        state: 'failed',
        note: wordsOf(error),
        actions: [RETRY],
      });
    }
  }

  private async signIn(
    link: OpenLink,
    setup: Setup,
    known: KnownLogin,
    { term, logins }: LoginsThere,
  ): Promise<void> {
    const id = idOf(known);
    const reading = logins.find((login) => login.id === id);
    if (setup.waits.has(id)) {
      return;
    }
    if (reading === undefined) {
      // An older Geniro there knows no such sign-in.
      setup.rows.delete(id);
      this.announce();
      return;
    }
    const { standing, mark, from, blocked } = reading;
    if (reading.hosts === null) {
      // Its hosts had no time to answer the machine: the next look asks again.
      return;
    }
    const seen = this.seen.of(link.id, id);
    const hosts =
      (await known.login?.hostsOf(
        refOf(link),
        reading,
        from === null || from === (await this.profile.ownId()),
      )) ?? null;
    if (hosts !== null) {
      await this.signInHosts(link, setup, known as SharedLogin, {
        term,
        hosts,
        blocked,
      });
      return;
    }
    const lapsed =
      seen !== 'left' &&
      (seen === 'in' || standing === 'ended' || standing === 'refused');
    const out: SignInStanding = lapsed ? 'ended' : 'off';
    const problem = setup.problems.get(id) ?? null;
    const show = (row: RowLook, look: SignInLook): void =>
      this.show(
        setup,
        this.rowOf(
          known,
          {
            ...row,
            ...(problem !== null && !row.fix ? { note: problem } : {}),
          },
          { problem, ...look },
        ),
      );
    const showIn = (row: RowLook, look: Partial<SetupSignIn>): void => {
      this.seen.note(link.id, id, 'in');
      show(row, { standing: 'in', from: 'this-mac', ...look });
    };
    if (standing === 'missing' && (await this.unused(known, out, show))) {
      return;
    }
    if (blocked !== null) {
      show(
        {
          state: 'needs-you',
          note: blocked.reason,
          fix: blocked.fix,
          actions: [RETRY],
        },
        { standing: 'absent', problem: blocked.reason },
      );
      return;
    }
    if (standing === 'own') {
      this.seen.note(link.id, id, 'in');
      this.show(setup, this.ownRow(known));
      return;
    }
    if (known.login === null || standing === 'ended') {
      show(
        {
          state: 'needs-you',
          note:
            known.login === null
              ? known.reason
              : 'The sign-in made on this server ended.',
          actions: [SIGN_IN],
        },
        { standing: out },
      );
      return;
    }
    const { login, agent } = known;
    const own = agent === null ? [] : [SIGN_IN];
    if (
      standing === 'held' &&
      from !== null &&
      from !== (await this.profile.ownId())
    ) {
      showIn(
        { state: 'done', note: 'Signed in from another Mac.' },
        { from: 'other-mac' },
      );
      return;
    }
    if (standing === 'refused') {
      await login.refused(mark);
    }
    const offer = await login.offer();
    if (
      standing === 'held' &&
      (offer.kind !== 'ready' || offer.mark === mark)
    ) {
      const until = offer.kind === 'ready' ? offer.until : null;
      const soon =
        until !== null && Date.parse(until) - Date.now() < RENEW_BEFORE_MS;
      if (soon) {
        showIn(
          {
            state: 'needs-you',
            note: `This sign-in ends on ${dayOf(until)}. One sign-in renews it on every server.`,
            actions: [RENEW],
          },
          { standing: 'ending', until },
        );
      } else {
        showIn(givenRow(login, own), { until });
      }
      return;
    }
    if (offer.kind !== 'ready') {
      show(waitsFor(login, offer, own), { standing: out });
    } else if (!setup.stuck.has(id)) {
      await this.give(link, setup, known, {
        term: async () => term,
        renew: false,
        standing: 'giving',
      });
    }
  }

  /** A sign-in this Mac does without too is offered, never asked for. */
  private async unused(
    known: KnownLogin,
    out: SignInStanding,
    show: (row: RowLook, look: SignInLook) => void,
  ): Promise<boolean> {
    const { login, agent } = known;
    const offer = (await login?.offer()) ?? null;
    if (offer?.kind === 'ready') {
      return false;
    }
    if (agent === null) {
      if (login === null || offer === null) {
        return false;
      }
      show(
        {
          ...waitsFor(login, offer, []),
          ...(out === 'ended' ? {} : { state: 'optional' }),
        },
        { standing: out },
      );
      return true;
    }
    if (!this.logins.signedOutHere(agent)) {
      return false;
    }
    show(
      {
        ...(login === null || offer === null
          ? { actions: [SIGN_IN] }
          : waitsFor(login, offer, [SIGN_IN])),
        state: 'optional',
        note: 'You are not signed in to it on this Mac either.',
      },
      { standing: out },
    );
    return true;
  }

  /** The user's press: a sign-in made on this Mac. */
  private async signInHere(
    link: OpenLink,
    setup: Setup,
    known: KnownLogin,
  ): Promise<void> {
    if (known.login === null) {
      return;
    }
    const renew =
      setup.rows
        .get(idOf(known))
        ?.actions.some(({ label }) => label === RENEW.label) === true;
    await this.give(link, setup, known, {
      term: async () => (await this.ask(link)).term,
      renew,
      standing: 'opening',
    }).catch(() => undefined);
    this.lookAgain();
  }

  private async give(
    link: OpenLink,
    setup: Setup,
    known: KnownLogin & { login: MachineLogin<unknown> },
    {
      term,
      renew,
      standing,
    }: {
      /** What the machine wants said with a sign-in now. */
      term: () => Promise<string>;
      renew: boolean;
      standing: SignInStanding;
    },
  ): Promise<void> {
    const { login, agent } = known;
    const { id } = login;
    const own = agent === null ? [] : [SIGN_IN];
    if (setup.waits.has(id)) {
      return;
    }
    const out = this.without(link.id, setup, known);
    const begun = this.rowOf(
      known,
      { state: 'working', note: 'Signing in' },
      { standing },
    );
    try {
      const done = await this.waiting(setup, begun, async (ask) => {
        const said = await term();
        const grant = await this.inTurn(id, ask.signal, () =>
          login.grant(refOf(link), { ...ask, renew }),
        );
        await this.handOver(link, login, said, grant, ask.signal);
      });
      if (!done) {
        return;
      }
      const offer = await login.offer();
      this.seen.note(link.id, id, 'in');
      this.show(
        setup,
        this.rowOf(known, givenRow(login, own), {
          standing: 'in',
          from: 'this-mac',
          until: offer.kind === 'ready' ? offer.until : null,
        }),
      );
    } catch (error) {
      if (error instanceof MachineRefusal && error.code === OWN_SIGN_IN_CODE) {
        this.show(setup, this.ownRow(known));
        return;
      }
      const problem = wordsOf(error);
      setup.problems.set(id, problem);
      const offer = await login.offer();
      if (offer.kind === 'ready') {
        setup.stuck.add(id);
      }
      this.show(
        setup,
        this.rowOf(
          known,
          {
            ...(offer.kind === 'ready'
              ? { state: 'failed', actions: [RETRY, ...own] }
              : waitsFor(login, offer, own)),
            note: problem,
          },
          { ...out, problem },
        ),
      );
      this.requireOpen(link, error);
    }
  }

  private async handOver(
    link: OpenLink,
    login: MachineLogin<unknown>,
    term: string,
    grant: unknown,
    signal: AbortSignal,
  ): Promise<void> {
    try {
      signal.throwIfAborted();
      await this.client.json(this.sameMachine(link), {
        method: 'PUT',
        path: `/v1/machine-intake/logins/${login.id}`,
        body: { term, from: await this.profile.ownId(), grant },
        guest: false,
        timeoutMs: GIVE_TIMEOUT_MS,
      });
    } catch (error) {
      const mayHoldIt = error instanceof MachineAnswerLost && !signal.aborted;
      if (!mayHoldIt) {
        await login.discard(grant).catch(() => undefined);
      }
      throw error;
    }
  }

  /** One line for a sign-in to several hosts: what this Mac can give goes, each host by itself, and the line says how each stands. */
  private async signInHosts(
    link: OpenLink,
    setup: Setup,
    known: SharedLogin,
    {
      term,
      hosts,
      blocked,
    }: { term: string; hosts: HostStand[]; blocked: LoginBlock | null },
  ): Promise<void> {
    const { login } = known;
    const { id } = login;
    if (hosts.length === 0) {
      if (setup.rows.delete(id)) {
        this.announce();
      }
      return;
    }
    const begin = (note: string): void => {
      if (setup.rows.get(id)?.state !== 'done') {
        this.show(
          setup,
          this.rowOf(known, { state: 'working', note }, { standing: 'giving' }),
        );
      }
    };
    const isStuck = setup.stuck.has(id);
    if (blocked !== null && !isStuck) {
      begin(INSTALLING);
      try {
        await this.client.json(link, {
          method: 'POST',
          path: `/v1/machine-intake/logins/${id}/equip`,
          guest: false,
          timeoutMs: EQUIP_TIMEOUT_MS,
        });
      } catch (error) {
        this.requireOpen(link, error);
        setup.stuck.add(id);
        setup.problems.set(id, wordsOf(error));
      }
    }
    if (blocked !== null && setup.stuck.has(id)) {
      const problem = setup.problems.get(id) ?? blocked.reason;
      this.show(
        setup,
        this.rowOf(
          known,
          { state: 'needs-you', note: problem, actions: [RETRY] },
          { standing: 'absent', problem },
        ),
      );
      return;
    }
    const missing = hosts.flatMap(({ host, state }) =>
      state === 'give' && !setup.stuck.has(partOf(id, host)) ? [host] : [],
    );
    // Meanwhile a press may have begun a sign-in by a code.
    if (setup.waits.has(id)) {
      return;
    }
    if (missing.length === 0) {
      this.showHosts(link.id, setup, known, hosts);
      return;
    }
    begin('Signing in');
    const wait = new AbortController();
    setup.waits.set(id, wait);
    try {
      for (const host of missing) {
        await this.giveHost(link, setup, login, { term, host, wait });
      }
    } finally {
      setup.waits.delete(id);
    }
    this.showHosts(
      link.id,
      setup,
      known,
      (await this.standsNow(link, login)) ?? hosts,
    );
  }

  /** What goes wrong with one host is said of it alone. */
  private async giveHost(
    link: OpenLink,
    setup: Setup,
    login: MachineLogin<unknown>,
    {
      term,
      host,
      wait: { signal },
    }: { term: string; host: string; wait: AbortController },
  ): Promise<void> {
    const part = partOf(login.id, host);
    try {
      const grant = await this.inTurn(login.id, signal, () =>
        login.grant(refOf(link), {
          signal,
          renew: false,
          hosts: [host],
          open: NEVER_ASKED,
          waits: NEVER_ASKED,
          code: NEVER_ASKED,
        }),
      );
      await this.handOver(link, login, term, grant, signal);
      setup.problems.delete(part);
    } catch (error) {
      setup.stuck.add(part);
      setup.problems.set(part, wordsOf(error));
      this.requireOpen(link, error);
    }
  }

  /** How the hosts stand once something was done about them. */
  private async standsNow(
    link: OpenLink,
    login: MachineLogin<unknown>,
  ): Promise<HostStand[] | null> {
    const { logins } = await this.ask(link);
    const reading = logins.find(({ id }) => id === login.id);
    return reading === undefined || reading.hosts === null
      ? null
      : login.hostsOf(
          refOf(link),
          reading,
          reading.from === null ||
            reading.from === (await this.profile.ownId()),
        );
  }

  private showHosts(
    machineId: string,
    setup: Setup,
    known: SharedLogin,
    stands: readonly HostStand[],
  ): void {
    const { id } = known.login;
    const hosts = stands.map((stand): SignInHost => {
      const { host } = stand;
      const from = signedInBy(stand);
      if (from !== null) {
        return { host, state: 'in', from, why: null };
      }
      // What went wrong just now says more than that the host is not signed in to.
      const why =
        setup.problems.get(partOf(id, host)) ??
        ('why' in stand ? stand.why : null);
      const state =
        stand.state === 'code' || stand.state === 'ended'
          ? stand.state
          : 'failed';
      return { host, state, from, why };
    });
    const signedIn = hosts.filter(({ state }) => state === 'in');
    const out = hosts.filter(({ state }) => state !== 'in');
    const isLeft = this.seen.of(machineId, id) === 'left';
    const standing: SignInStanding =
      signedIn.length > 0
        ? 'in'
        : !isLeft && out.some(({ state }) => state === 'ended')
          ? 'ended'
          : 'off';
    if (standing === 'in') {
      this.seen.note(machineId, id, 'in');
    }
    const byCode = stands.flatMap((stand) =>
      stand.state === 'code' || (stand.state === 'ended' && stand.byCode)
        ? [stand.host]
        : [],
    );
    const actions: SetupAction[] = [
      ...(out.length > byCode.length ? [RETRY] : []),
      ...byCode.map((host) => ({ ...SIGN_IN, host })),
      ...(out.length === 0
        ? stands.flatMap((stand) =>
            signedInBy(stand) === 'this-mac'
              ? [{ ...SIGN_IN_THERE, host: stand.host }]
              : [],
          )
        : []),
    ];
    const problem =
      standing === 'off' && !isLeft
        ? (out.find(
            ({ host, state }) =>
              state === 'failed' || setup.problems.has(partOf(id, host)),
          )?.why ?? null)
        : null;
    this.show(
      setup,
      this.rowOf(
        known,
        {
          state:
            out.length === 0
              ? 'done'
              : standing === 'off' && (isLeft || out.length === byCode.length)
                ? 'optional'
                : 'needs-you',
          note: problem ?? out[0]?.why ?? null,
          actions,
        },
        {
          standing,
          problem,
          hosts,
          from:
            signedIn.find(({ from }) => from === 'this-mac')?.from ??
            signedIn[0]?.from ??
            null,
        },
      ),
    );
  }

  /** A sign-in the CLI over there makes to one host, by a code the user types on that host's page. */
  private async signInByCode(
    link: OpenLink,
    setup: Setup,
    known: KnownLogin,
    host: string,
  ): Promise<void> {
    const id = idOf(known);
    const { login } = known;
    const isOffered = setup.rows
      .get(id)
      ?.actions.some((action) => action.host === host);
    if (login === null || setup.waits.has(id) || isOffered !== true) {
      return;
    }
    const begun = this.rowOf(
      known,
      { state: 'working', note: 'Asking for a code', actions: [CANCEL] },
      { standing: 'opening' },
    );
    try {
      const done = await this.waiting(setup, begun, (ask) =>
        this.throughHostCode(link, host, ask),
      );
      if (done) {
        setup.problems.delete(partOf(id, host));
      }
    } catch (error) {
      setup.problems.set(partOf(id, host), wordsOf(error));
    }
    this.show(
      setup,
      this.rowOf(
        known,
        { state: 'working', note: 'Signing in' },
        { standing: 'giving' },
      ),
    );
    this.start(link.id, 'logins');
  }

  private async throughHostCode(
    link: OpenLink,
    host: string,
    ask: SignInAsk,
  ): Promise<void> {
    const speak = async (
      method: string,
      path: string,
      body?: unknown,
    ): Promise<CodeSignInSession> =>
      CodeSignInSessionSchema.parse(
        await this.client.json(link, {
          method,
          path: `/v1/code-accounts/sign-ins${path}`,
          ...(body === undefined ? {} : { body }),
          guest: false,
          timeoutMs: START_TIMEOUT_MS,
        }),
      );
    let session = await speak('POST', '', {
      target: { host: 'gitlab', server: host },
    });
    const { id } = session;
    try {
      let isShown = false;
      while (session.status === 'waiting') {
        const { code, url } = session;
        if (!isShown && code !== null && url !== null) {
          isShown = true;
          ask.code({
            host,
            code,
            url: pageOfHost(url, host),
            minutes: HOST_CODE_MINUTES,
          });
        }
        await pause(SIGN_IN_POLL_MS, ask.signal);
        session = await speak('GET', `/${id}`);
      }
      if (session.status !== 'done') {
        throw new Error(
          session.needsToken
            ? `${host} gives no code. Sign in there on the server itself with glab auth login.`
            : (session.message ?? `Nobody finished the sign-in to ${host}.`),
        );
      }
    } catch (error) {
      await speak('DELETE', `/${id}`).catch(() => undefined);
      throw error;
    }
  }

  /** A sign-in the CLI over there makes for itself, through the browser of who pressed: this Mac's, or a chat's. */
  private async signInThere(
    link: OpenLink,
    setup: Setup,
    known: KnownLogin,
    inChat: ChatSignIn | null = null,
  ): Promise<void> {
    const { agent } = known;
    const id = idOf(known);
    if (agent === null || setup.waits.has(id)) {
      return;
    }
    const out = this.without(link.id, setup, known);
    const begun = this.rowOf(
      known,
      { state: 'working', note: 'Opening the sign-in page' },
      { standing: 'opening', inChat },
    );
    const askCode = (
      giveCode: ((code: string) => Promise<void>) | null,
      note?: string,
    ): void => {
      const shown = setup.rows.get(id);
      if (giveCode === null) {
        setup.codes.delete(id);
      } else {
        setup.codes.set(id, giveCode);
      }
      if (shown !== undefined) {
        this.show(setup, {
          ...shown,
          asksCode: giveCode !== null,
          ...(note === undefined ? {} : { note }),
        });
      }
    };
    try {
      const done = await (inChat === null
        ? this.waiting(setup, begun, (ask) =>
            this.throughBrowser(link, agent, ask, askCode),
          )
        : this.waiting(
            setup,
            begun,
            (ask) => this.throughDevice(link, agent, ask, askCode),
            // The page is opened from the chat, by a press there.
            () => Promise.resolve(),
          ));
      if (done) {
        this.show(
          setup,
          this.rowOf(
            known,
            { state: 'working', note: 'Signing in' },
            { standing: 'giving' },
          ),
        );
      }
    } catch (error) {
      const problem = wordsOf(error);
      setup.problems.set(id, problem);
      this.show(
        setup,
        this.rowOf(
          known,
          { state: 'needs-you', note: problem, actions: [SIGN_IN] },
          { ...out, problem },
        ),
      );
    }
    this.start(link.id, 'logins');
  }

  private hostsOf(agent: AgentKind): readonly string[] {
    return signInHosts(this.adapters.for(agent).getConfig().auth.loginHosts);
  }

  private async speak(
    link: OpenLink,
    method: string,
    path: string,
    body?: unknown,
  ): Promise<LoginSession> {
    return LoginSessionSchema.parse(
      await this.client.json(link, {
        method,
        path: `/v1/auth/${path}`,
        ...(body === undefined ? {} : { body }),
        guest: false,
        timeoutMs: START_TIMEOUT_MS,
      }),
    );
  }

  /** Why a sign-in over there came to nothing, in the words of its CLI. */
  private endedWithout(agent: AgentKind, { message }: LoginSession): Error {
    return new Error(
      message ??
        `${this.nameOf(agent)} ended the sign-in on the server and did not say why. Try again.`,
    );
  }

  /**
   * The sign-in of a CLI whose browser cannot come back to it: the page takes
   * or shows a code, or tells the vendor alone, so it finishes on any device.
   */
  private async throughDevice(
    link: OpenLink,
    agent: AgentKind,
    ask: SignInAsk,
    askCode: (
      give: ((code: string) => Promise<void>) | null,
      note?: string,
    ) => void,
  ): Promise<void> {
    const hosts = this.hostsOf(agent);
    let session = await this.speak(
      link,
      'POST',
      `login?${new URLSearchParams({ agent })}`,
    );
    const { id } = session;
    const giveCode = async (code: string): Promise<void> => {
      askCode(null, 'Signing in');
      await this.speak(link, 'POST', `login/${id}/code`, { code });
    };
    try {
      let shown: string | null = null;
      while (session.status === 'waiting' || session.status === 'needs_code') {
        ask.signal.throwIfAborted();
        if (session.url !== null && session.url !== shown) {
          shown = session.url;
          await ask.open(vendorPage(session.url, hosts));
        }
        if (session.status === 'needs_code') {
          askCode(
            giveCode,
            'Open the page, sign in, then paste the code it shows.',
          );
        } else if (shown !== null) {
          askCode(null, session.message ?? 'Open the page and sign in.');
        }
        await pause(SIGN_IN_POLL_MS, ask.signal);
        session = await this.speak(link, 'GET', `login/${id}`);
      }
      if (session.status !== 'succeeded') {
        throw this.endedWithout(agent, session);
      }
    } catch (error) {
      await this.speak(link, 'POST', `login/${id}/cancel`).catch(
        () => undefined,
      );
      throw error;
    } finally {
      askCode(null);
    }
  }

  private async throughBrowser(
    link: OpenLink,
    agent: AgentKind,
    ask: SignInAsk,
    askCode: (give: ((code: string) => Promise<void>) | null) => void,
  ): Promise<void> {
    const hosts = this.hostsOf(agent);
    const speak = (method: string, path: string, body?: unknown) =>
      this.speak(link, method, path, body);
    let session = await speak(
      'POST',
      `login?${new URLSearchParams({ agent, browser: 'elsewhere' })}`,
    );
    const { id } = session;
    /** How the CLI itself says it went: only then is the browser told. */
    const verdict = Promise.withResolvers<void>();
    verdict.promise.catch(() => undefined);
    let back: BrowserReturn | null = null;
    const lost: Error[] = [];
    const leadTo = async ({ url, returnsTo }: LoginSession): Promise<void> => {
      const page = vendorPage(url ?? '', hosts);
      back?.close();
      const mine = await awaitBrowserReturn({
        to: returnsTo ?? null,
        signal: ask.signal,
        take: async (query) => {
          await speak('POST', `login/${id}/return`, {
            query: query.toString(),
          });
          await verdict.promise;
          return null;
        },
      });
      back = mine;
      mine.returned.catch((why: unknown) => {
        if (back === mine) {
          lost.push(new Error(wordsOf(why)));
        }
      });
      await ask.open(mine.startAt(page));
    };
    const giveCode = async (code: string): Promise<void> => {
      askCode(null);
      await speak('POST', `login/${id}/code`, { code });
    };
    try {
      let shown: string | null = null;
      while (session.status === 'waiting' || session.status === 'needs_code') {
        ask.signal.throwIfAborted();
        if (session.url !== null && session.url !== shown) {
          shown = session.url;
          await leadTo(session);
        }
        askCode(session.status === 'needs_code' ? giveCode : null);
        await pause(SIGN_IN_POLL_MS, ask.signal);
        if (lost[0] !== undefined) {
          throw lost[0];
        }
        session = await speak('GET', `login/${id}`);
      }
      if (session.status !== 'succeeded') {
        throw this.endedWithout(agent, session);
      }
      verdict.resolve();
    } catch (error) {
      verdict.reject(error);
      await speak('POST', `login/${id}/cancel`).catch(() => undefined);
      throw error;
    } finally {
      const last = back as BrowserReturn | null;
      back = null;
      last?.close();
      askCode(null);
    }
  }

  /**
   * Runs a sign-in that may wait for the browser, so that its row shows the page
   * and can be cancelled. False when the user gave it up: the row stands as it
   * did before the press.
   */
  private async waiting(
    setup: Setup,
    begun: SetupRow,
    step: (ask: SignInAsk) => Promise<void>,
    openPage: PageOpener = this.openPage,
  ): Promise<boolean> {
    const row = begun.id;
    const before = setup.rows.get(row);
    const problem = setup.problems.get(row);
    const wait = new AbortController();
    const late = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const giveItTime = (
      ms = SIGN_IN_TIMEOUT_MS,
      words = 'Nobody finished the sign-in in the browser within 5 minutes.',
    ): void => {
      clearTimeout(timer);
      timer = setTimeout(() => late.abort(new Error(words)), ms);
    };
    const show = (
      page: string | null,
      standing: 'browser' | 'unopened',
    ): void => {
      const shown = setup.rows.get(row);
      if (shown?.signIn) {
        this.show(setup, {
          ...shown,
          note:
            standing === 'browser'
              ? 'Waiting for your browser'
              : 'Your browser did not open. Open the page yourself.',
          page,
          actions: [CANCEL],
          signIn: {
            ...shown.signIn,
            standing,
            until: new Date(Date.now() + SIGN_IN_TIMEOUT_MS).toISOString(),
          },
        });
      }
    };
    setup.waits.set(row, wait);
    setup.problems.delete(row);
    this.show(setup, begun);
    giveItTime();
    try {
      await step({
        renew: false,
        hosts: [],
        signal: AbortSignal.any([wait.signal, late.signal]),
        open: async (url) => {
          giveItTime();
          show(url, 'browser');
          await openPage(url).catch(() => show(url, 'unopened'));
        },
        waits: () => {
          giveItTime();
          show(null, 'browser');
        },
        code: (code) => {
          const ms = code.minutes * 60_000;
          giveItTime(
            ms,
            `Nobody typed the code on ${code.host} within ${code.minutes} minutes.`,
          );
          const shown = setup.rows.get(row);
          if (shown?.signIn) {
            this.show(setup, {
              ...shown,
              note: `Type the code on the ${code.host} page`,
              actions: [CANCEL],
              signIn: {
                ...shown.signIn,
                standing: 'code',
                code,
                until: new Date(Date.now() + ms).toISOString(),
              },
            });
          }
        },
      });
      return true;
    } catch (error) {
      if (!(wait.signal.reason instanceof GivenUpError)) {
        throw error;
      }
      if (problem !== undefined) {
        setup.problems.set(row, problem);
      }
      if (before !== undefined) {
        this.show(setup, before);
      }
      return false;
    } finally {
      clearTimeout(timer);
      setup.waits.delete(row);
    }
  }

  /** Whoever gives up while another machine is asked for does not wait for it. */
  private async inTurn<T>(
    id: string,
    signal: AbortSignal,
    work: () => Promise<T>,
  ): Promise<T> {
    const before = this.turns.get(id) ?? Promise.resolve();
    const mine = untilAborted(before, signal).then(work);
    this.turns.set(id, Promise.allSettled([before, mine]));
    return mine;
  }

  private async ask(link: OpenLink): Promise<LoginsThere> {
    return LoginsThereSchema.parse(
      await this.client.json(link, {
        method: 'GET',
        path: '/v1/machine-intake',
        guest: false,
      }),
    );
  }

  /** The machine a sign-in was made for, as it is reached now: a browser trip is long enough for another to stand in its place. */
  private sameMachine({ id, geniroId, name }: OpenLink): OpenLink {
    const now = this.links.require(id, name);
    if (now.geniroId !== geniroId) {
      throw new Error(
        `Another Geniro answers as ${name} now, so nothing was given to it.`,
      );
    }
    return now;
  }

  /** A machine that went silent ends the whole run; anything else is one step's failure. */
  private requireOpen({ id }: OpenLink, error: unknown): void {
    if (this.links.open(id) === null) {
      throw error;
    }
  }

  private nameOf(kind: AgentKind): string {
    return this.adapters.for(kind).getConfig().identity.shortName;
  }

  /** How a sign-in stands when the one under way comes to nothing. */
  private without(
    machineId: string,
    setup: Setup,
    known: KnownLogin,
  ): SignInLook {
    const id = idOf(known);
    const now = setup.rows.get(id)?.signIn;
    if (now?.standing === 'in' || now?.standing === 'ending') {
      return now;
    }
    const lapsed =
      now?.standing === 'ended' || this.seen.of(machineId, id) === 'in';
    return { standing: lapsed ? 'ended' : 'off' };
  }

  private rowOf(
    { agent, login, ...known }: KnownLogin,
    row: RowLook,
    look: SignInLook,
  ): SetupRow {
    return {
      ...BLANK,
      id: login?.id ?? agent!,
      title: login?.title ?? ('title' in known ? known.title : ''),
      ...row,
      signIn: {
        agent,
        problem: null,
        everyServer: login?.everyServer ?? false,
        from: null,
        until: null,
        inChat: null,
        code: null,
        hosts: [],
        page:
          agent === null
            ? null
            : this.adapters.for(agent).getConfig().auth.signInPage,
        brings: login?.lacks ?? null,
        ...look,
      },
    };
  }

  private ownRow(known: KnownLogin): SetupRow {
    return this.rowOf(
      known,
      { state: 'done', note: 'Signed in on this server.' },
      { standing: 'in', from: 'server' },
    );
  }

  private show(
    setup: Setup,
    row: Partial<SetupRow> & Pick<SetupRow, 'id' | 'title' | 'state'>,
  ): void {
    const next: SetupRow = {
      ...BLANK,
      ...row,
    };
    if (JSON.stringify(setup.rows.get(row.id)) !== JSON.stringify(next)) {
      setup.rows.set(row.id, next);
      this.announce();
    }
  }

  private announce(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }
}

const BLANK: Omit<SetupRow, 'id' | 'title' | 'state'> = {
  note: null,
  stays: [],
  fix: null,
  page: null,
  asksCode: false,
  actions: [],
  signIn: null,
};

function rowOfLine({
  id,
  title,
  state,
  holds,
  stayed,
  problem,
}: SyncLine): SetupRow {
  return {
    ...BLANK,
    id,
    title,
    state,
    note: problem ?? (holds.join(', ') || null),
    stays: stayed,
    actions: state === 'failed' ? [RETRY] : [],
  };
}

function machineSilent(): ConflictException {
  return new ConflictException(
    'MACHINE_SILENT',
    'This server does not answer now. Try again when it does.',
  );
}

function rowUnknown(): NotFoundException {
  return new NotFoundException(
    'SETUP_ROW_UNKNOWN',
    'This machine has no such step now.',
  );
}

function giveUp({ waits }: Setup, row: string): void {
  waits.get(row)?.abort(new GivenUpError('You stopped the sign-in.'));
}

function refOf({ id, geniroId }: OpenLink): MachineRef {
  return { id, geniroId };
}

/** What is given host by host asks the user nothing. */
const NEVER_ASKED = (): never => {
  throw new Error('This sign-in is given without a question.');
};

/** Who signed the machine in to the host, or null where it is not. */
function signedInBy(stand: HostStand): SetupSignIn['from'] {
  return stand.state === 'in'
    ? stand.by
    : stand.state === 'give' && stand.isIn
      ? 'this-mac'
      : null;
}

/** What is kept of one host in a row that stands for several. */
function partOf(row: string, host: string): string {
  return `${row} ${host}`;
}

/** Of the row and of every part of it. */
function dropOf(row: string, kept: Set<string> | Map<string, unknown>): void {
  for (const key of kept.keys()) {
    if (key === row || key.startsWith(partOf(row, ''))) {
      kept.delete(key);
    }
  }
}

/** The page a machine says its host takes the code on, once it is that host's own. */
function pageOfHost(page: string, host: string): string {
  const url = URL.canParse(page) ? new URL(page) : null;
  if (
    url?.protocol !== 'https:' ||
    url.host !== host ||
    url.username !== '' ||
    url.password !== ''
  ) {
    throw new Error(
      'The server named a page that is not of this sign-in, so nothing was opened.',
    );
  }
  return url.href;
}

function idOf(known: KnownLogin): string {
  return known.login?.id ?? known.agent!;
}

function titleOf(known: KnownLogin): string {
  return known.login === null ? known.title : known.login.title;
}

function waitsFor(
  { everyServer }: MachineLogin<unknown>,
  offer: Exclude<LoginOffer, { kind: 'ready' }>,
  own: SetupAction[],
): RowLook {
  return offer.kind === 'ask'
    ? {
        state: 'needs-you',
        note:
          offer.why ??
          (everyServer
            ? 'One sign-in here serves every server.'
            : 'Each server has a sign-in of its own.'),
        actions: [
          { kind: 'grant', label: offer.button },
          ...own.map(() => SIGN_IN_THERE),
        ],
      }
    : {
        state: 'needs-you',
        note: offer.reason,
        fix: offer.fix,
        actions: own.length > 0 ? own : [RETRY],
      };
}

/** Signed in by what this Mac gave. */
function givenRow(
  { lacks }: MachineLogin<unknown>,
  own: SetupAction[],
): RowLook {
  return {
    state: 'done',
    note:
      lacks === null
        ? null
        : `Works without ${lacks}. Sign in on this server to have them.`,
    actions: lacks === null ? [] : own,
  };
}

function endWaits({ waits }: Setup): void {
  for (const wait of waits.values()) {
    wait.abort(new Error('The machine is not set up any more.'));
  }
}

function wordsOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function dayOf(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(new Date(iso));
}

/** Waits for what never fails, or no longer than the signal lets it. */
function untilAborted(
  work: Promise<unknown>,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const end = (): void => reject(signal.reason as Error);
    if (signal.aborted) {
      end();
      return;
    }
    signal.addEventListener('abort', end, { once: true });
    void work.then(() => {
      signal.removeEventListener('abort', end);
      resolve();
    });
  });
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', end);
      resolve();
    }, ms);
    const end = (): void => {
      clearTimeout(timer);
      reject(signal.reason as Error);
    };
    signal.addEventListener('abort', end, { once: true });
  });
}
