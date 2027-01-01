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
  MachineSync,
  type SyncLine,
} from '../../machine-sync/services/machine-sync.service';
import {
  type LoginOffer,
  type MachineLogin,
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
const SIGN_IN_POLL_MS = 1_000;
/** A CLI that keeps no usable word of its page is given up on. */
const START_TIMEOUT_MS = 25_000;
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

interface Setup {
  rows: Map<string, SetupRow>;
  running: Promise<void> | null;
  /** Asked for while it ran. */
  again: 'all' | 'logins' | null;
  /** The browser waits under way, by row. */
  waits: Map<string, AbortController>;
  /** What takes the code of the page to the CLI there, by row, while it is asked for. */
  codes: Map<string, (code: string) => Promise<void>>;
  /** Why a sign-in did not come about, by row, until the next press. */
  problems: Map<string, string>;
  /** What this Mac has and could not hand over: tried again on a press, not each minute. */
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

  press(machineId: string, { row, kind }: SetupPress): void {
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
    setup.stuck.delete(row);
    if (kind === 'retry') {
      setup.problems.delete(row);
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
      : this.signInThere(link, setup, known));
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
    setup.problems.delete(id);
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

  private lookAgain(): void {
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
    for (const row of [
      { id: AGENTS_ROW, title: AGENTS_TITLE, state: 'waiting' as const },
      { id: OWNER_ROW, title: OWNER_TITLE, state: 'waiting' as const },
      ...this.wanted().map((known) =>
        this.rowOf(known, { state: 'waiting' }, { standing: 'waits' }),
      ),
    ]) {
      if (!setup.rows.has(row.id)) {
        this.show(setup, row);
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
    if (reading === undefined || setup.waits.has(id)) {
      return;
    }
    const { standing, mark, from, blocked } = reading;
    const seen = this.seen.of(link.id, id);
    const lapsed =
      known.agent !== null &&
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
      if (login === null || offer?.kind !== 'unavailable') {
        return false;
      }
      show(
        { ...waitsFor(login, offer, []), state: 'optional' },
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
          login.grant(
            { id: link.id, geniroId: link.geniroId },
            { ...ask, renew },
          ),
        );
        try {
          ask.signal.throwIfAborted();
          await this.client.json(this.sameMachine(link), {
            method: 'PUT',
            path: `/v1/machine-intake/logins/${id}`,
            body: { term: said, from: await this.profile.ownId(), grant },
            guest: false,
          });
        } catch (error) {
          const mayHoldIt =
            error instanceof MachineAnswerLost && !ask.signal.aborted;
          if (!mayHoldIt) {
            await login.discard(grant).catch(() => undefined);
          }
          throw error;
        }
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
    const giveItTime = (): void => {
      clearTimeout(timer);
      timer = setTimeout(
        () => late.abort(new DOMException('', 'TimeoutError')),
        SIGN_IN_TIMEOUT_MS,
      );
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
      known.agent !== null &&
      (now?.standing === 'ended' || this.seen.of(machineId, id) === 'in');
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
  if (error instanceof DOMException && error.name === 'TimeoutError') {
    return 'Nobody finished the sign-in in the browser within 5 minutes.';
  }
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
