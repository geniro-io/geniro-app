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
  LoginNotAllowedError,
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
  type LoginsThere,
  LoginsThereSchema,
  type MachineSetups,
  type SetupAction,
  type SetupCode,
  type SetupPress,
  type SetupRow,
} from '../machine-setup.types';
import {
  type KnownLogin,
  MachineLogins,
  OWN_SIGN_IN_CODE,
} from './machine-logins.service';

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
const AGENTS_TITLE = 'Agent apps';
const OWNER_ROW = 'owner';
const OWNER_TITLE = 'Git name, time zone and language';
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

interface Setup {
  rows: Map<string, SetupRow>;
  running: Promise<void> | null;
  /** Asked for while it ran. */
  again: 'all' | 'logins' | null;
  /** The browser waits under way, by row. */
  waits: Map<string, AbortController>;
  /** What takes the code of the page to the CLI there, by row, while it is asked for. */
  codes: Map<string, (code: string) => Promise<void>>;
  /** Why a sign-in the user pressed did not come about, by row, until the next press. */
  problems: Map<string, string>;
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
  /** Sign-ins whose browser trip failed: the next one waits for a press. */
  private readonly unfinished = new Set<string>();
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
    if (this.sync.linesOf(machineId).some(({ id }) => id === row)) {
      void this.sync.again(machineId);
      return;
    }
    const setup = this.setups.get(machineId);
    if (setup === undefined || !setup.rows.has(row)) {
      throw new NotFoundException(
        'SETUP_ROW_UNKNOWN',
        'This machine has no such step now.',
      );
    }
    if (kind !== 'cancel') {
      setup.problems.delete(row);
    }
    switch (kind) {
      case 'cancel':
        setup.waits.get(row)?.abort(new Error('You stopped the sign-in.'));
        return;
      case 'retry':
        this.unfinished.delete(row);
        this.start(machineId, 'all');
        return;
      case 'grant':
        void this.signInHere(machineId, setup, row);
        return;
      case 'sign-in':
        void this.signInThere(machineId, setup, row);
    }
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
      }
    }
    for (const id of known) {
      const link = this.links.open(id);
      if (link !== null && this.setups.get(id)?.session !== link.session) {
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
      session: null,
    };
    this.setups.set(machineId, setup);
    if (setup.running !== null) {
      setup.again = setup.again === 'all' ? 'all' : what;
      return;
    }
    if (what === 'all') {
      setup.session = link.session;
    }
    setup.running = this.run(link, setup, what)
      .catch((error: unknown) => {
        // The next connection goes on from here.
        setup.session = null;
        this.logger.warn(`setting a machine up stopped: ${wordsOf(error)}`);
        const silent = this.links.open(machineId) === null;
        for (const row of [...setup.rows.values()]) {
          if (row.state === 'working') {
            this.show(
              setup,
              silent
                ? {
                    ...row,
                    state: 'waiting',
                    note: null,
                    page: null,
                    actions: [],
                  }
                : {
                    ...row,
                    state: 'failed',
                    note: wordsOf(error),
                    page: null,
                    actions: [RETRY],
                  },
            );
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
      setup.problems.clear();
      this.lineUp(setup);
      await this.agentApps(link, setup);
      await this.owner(link, setup);
    }
    const there = await this.ask(link);
    this.links.setAgents(link.id, there.agents);
    const known = this.logins
      .all()
      .filter(({ agent }) => agent === null || there.agents.includes(agent));
    for (const [id] of setup.rows) {
      const gone =
        id !== AGENTS_ROW &&
        id !== OWNER_ROW &&
        !known.some((login) => idOf(login) === id);
      if (gone && !setup.waits.has(id)) {
        setup.rows.delete(id);
      }
    }
    // Not together with the steps before: a browser trip waits for a person.
    await Promise.all(
      known.map((login) => this.signIn(link, setup, login, there, what)),
    );
  }

  /** Every step stands in the list from the start, so its length says how much there is. */
  private lineUp(setup: Setup): void {
    const wanted = this.logins
      .all()
      .filter(({ agent }) => agent === null || isInstalled(agent));
    for (const { id, title } of [
      { id: AGENTS_ROW, title: AGENTS_TITLE },
      { id: OWNER_ROW, title: OWNER_TITLE },
      ...wanted.map((known) => ({ id: idOf(known), title: titleOf(known) })),
    ]) {
      if (!setup.rows.has(id)) {
        this.show(setup, { id, title, state: 'waiting' });
      }
    }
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
    const failures: string[] = [];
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
        failures.push(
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
      failures.length > 0
        ? {
            id: AGENTS_ROW,
            title,
            state: 'failed',
            note: `${failures.join('. ')}.`,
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
              note: 'Git has no name and email here or there, so agents cannot commit. Set them on this Mac, then try again.',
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
    what: 'all' | 'logins',
  ): Promise<void> {
    const id = idOf(known);
    const reading = logins.find((login) => login.id === id);
    if (reading === undefined || setup.waits.has(id)) {
      return;
    }
    const title = titleOf(known);
    const problem = setup.problems.get(id);
    const show = (row: Partial<SetupRow> & Pick<SetupRow, 'state'>): void =>
      this.show(setup, {
        id,
        title,
        ...row,
        ...(problem !== undefined && !row.fix ? { note: problem } : {}),
      });
    const { standing, mark, from, blocked } = reading;
    if (standing === 'missing' && (await this.unused(known, show))) {
      return;
    }
    if (blocked !== null) {
      show({
        state: 'needs-you',
        note: blocked.reason,
        fix: blocked.fix,
        actions: [RETRY],
      });
      return;
    }
    if (standing === 'own') {
      this.show(setup, ownRow(id, title));
      return;
    }
    if (known.login === null || standing === 'ended') {
      show({
        state: 'needs-you',
        note:
          known.login === null
            ? known.reason
            : 'The sign-in made on this server ended.',
        actions: [SIGN_IN],
      });
      return;
    }
    const { login, agent } = known;
    const own = agent === null ? [] : [SIGN_IN];
    if (
      standing === 'held' &&
      from !== null &&
      from !== (await this.profile.ownId())
    ) {
      show({ state: 'done', note: 'Signed in from another Mac.' });
      return;
    }
    if (standing === 'refused') {
      await login.refused(mark);
    }
    const offer = await login.offer();
    const same =
      standing === 'held' &&
      (offer.kind !== 'ready' || offer.mark === null || offer.mark === mark);
    if (same) {
      const ends = offer.kind === 'ready' ? offer.until : null;
      const soon =
        ends !== null && Date.parse(ends) - Date.now() < RENEW_BEFORE_MS;
      show(
        soon
          ? {
              state: 'needs-you',
              note: `This sign-in ends on ${dayOf(ends)}. One sign-in renews it on every server.`,
              actions: [{ kind: 'grant', label: 'Renew' }],
            }
          : {
              state: 'done',
              note:
                login.lacks === null
                  ? null
                  : `Works without ${login.lacks}. Sign in on this server to have them.`,
              actions: login.lacks === null ? [] : own,
            },
      );
      return;
    }
    if (what === 'logins' && setup.rows.get(id)?.state === 'failed') {
      return;
    }
    const asksBrowser = offer.kind === 'ready' && offer.mark === null;
    if (offer.kind === 'ready' && !(asksBrowser && this.unfinished.has(id))) {
      await this.give(link, setup, known, { term, renew: false });
      return;
    }
    show(waitsFor(offer, own));
  }

  /** A sign-in this Mac does without too is offered, never asked for. */
  private async unused(
    known: KnownLogin,
    show: (row: Partial<SetupRow> & Pick<SetupRow, 'state'>) => void,
  ): Promise<boolean> {
    const { login, agent } = known;
    const offer = (await login?.offer()) ?? null;
    if (agent === null) {
      const none = offer?.kind === 'unavailable';
      if (none) {
        show({ ...waitsFor(offer, []), state: 'optional' });
      }
      return none;
    }
    if (offer?.kind === 'ready' || !this.logins.signedOutHere(agent)) {
      return false;
    }
    show({
      ...(offer === null ? { actions: [SIGN_IN] } : waitsFor(offer, [SIGN_IN])),
      state: 'optional',
      note: 'You are not signed in to it on this Mac either.',
    });
    return true;
  }

  /** The user's press: a sign-in on this Mac that serves every machine. */
  private async signInHere(
    machineId: string,
    setup: Setup,
    row: string,
  ): Promise<void> {
    const known = this.logins.all().find((login) => idOf(login) === row);
    const link = this.links.open(machineId);
    if (known === undefined || known.login === null || link === null) {
      return;
    }
    this.unfinished.delete(row);
    const renew = setup.rows
      .get(row)
      ?.actions.some(
        ({ kind, label }) => kind === 'grant' && label === 'Renew',
      );
    await this.ask(link)
      .then(({ term }) =>
        this.give(link, setup, known, { term, renew: renew === true }),
      )
      .catch(() => undefined);
    this.lookAgain();
  }

  private async give(
    link: OpenLink,
    setup: Setup,
    known: KnownLogin & { login: MachineLogin<unknown> },
    { term, renew }: { term: string; renew: boolean },
  ): Promise<void> {
    const { login, agent } = known;
    const row = { id: login.id, title: login.title };
    const own = agent === null ? [] : [SIGN_IN];
    if (setup.waits.has(login.id)) {
      return;
    }
    this.show(setup, { ...row, state: 'working', note: 'Signing in' });
    try {
      await this.waiting(setup, login.id, async (ask) => {
        const grant = await this.inTurn(login.id, () => {
          ask.signal.throwIfAborted();
          return login.grant(
            { id: link.id, geniroId: link.geniroId },
            { ...ask, renew },
          );
        });
        try {
          ask.signal.throwIfAborted();
          await this.client.json(this.sameMachine(link), {
            method: 'PUT',
            path: `/v1/machine-intake/logins/${login.id}`,
            body: { term, from: await this.profile.ownId(), grant },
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
      this.show(setup, {
        ...row,
        state: 'done',
        note:
          login.lacks === null
            ? null
            : `Works without ${login.lacks}. Sign in on this server to have them.`,
        actions: login.lacks === null ? [] : own,
      });
    } catch (error) {
      if (error instanceof MachineRefusal && error.code === OWN_SIGN_IN_CODE) {
        this.show(setup, ownRow(login.id, login.title));
        return;
      }
      this.unfinished.add(login.id);
      setup.problems.set(login.id, wordsOf(error));
      const offer = await login.offer();
      this.show(setup, {
        ...row,
        ...(error instanceof LoginNotAllowedError || offer.kind !== 'ready'
          ? waitsFor(offer, own)
          : { state: 'failed', actions: [RETRY, ...own] }),
        note: wordsOf(error),
      });
      this.requireOpen(link, error);
    }
  }

  /** A sign-in the CLI over there makes for itself, through the browser of this Mac. */
  private async signInThere(
    machineId: string,
    setup: Setup,
    row: string,
  ): Promise<void> {
    const known = this.logins.all().find((login) => idOf(login) === row);
    const link = this.links.open(machineId);
    const agent = known?.agent ?? null;
    if (
      known === undefined ||
      agent === null ||
      link === null ||
      setup.waits.has(row)
    ) {
      return;
    }
    const title = titleOf(known);
    this.show(setup, {
      id: row,
      title,
      state: 'working',
      note: 'Opening the sign-in page',
    });
    try {
      await this.waiting(setup, row, (ask) =>
        this.throughBrowser(link, agent, ask, (giveCode) => {
          const shown = setup.rows.get(row);
          if (giveCode === null) {
            setup.codes.delete(row);
          } else {
            setup.codes.set(row, giveCode);
          }
          if (shown !== undefined) {
            this.show(setup, { ...shown, asksCode: giveCode !== null });
          }
        }),
      );
    } catch (error) {
      setup.problems.set(row, wordsOf(error));
      this.show(setup, {
        id: row,
        title,
        state: 'needs-you',
        note: wordsOf(error),
        actions: [SIGN_IN],
      });
    }
    this.start(machineId, 'logins');
  }

  private async throughBrowser(
    link: OpenLink,
    agent: AgentKind,
    ask: SignInAsk,
    askCode: (give: ((code: string) => Promise<void>) | null) => void,
  ): Promise<void> {
    const hosts = signInHosts(
      this.adapters.for(agent).getConfig().auth.loginHosts,
    );
    const speak = async (method: string, path: string, body?: unknown) =>
      LoginSessionSchema.parse(
        await this.client.json(link, {
          method,
          path: `/v1/auth/${path}`,
          ...(body === undefined ? {} : { body }),
          guest: false,
          timeoutMs: START_TIMEOUT_MS,
        }),
      );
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
        throw new Error(
          session.message ??
            `${this.nameOf(agent)} ended the sign-in on the server and did not say why. Try again.`,
        );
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

  /** Runs a step that may wait for the browser, so that the row can show the page and be cancelled. */
  private async waiting(
    setup: Setup,
    row: string,
    step: (ask: SignInAsk) => Promise<void>,
  ): Promise<void> {
    const wait = new AbortController();
    setup.waits.set(row, wait);
    const show = (page: string | null): void => {
      const shown = setup.rows.get(row);
      if (shown !== undefined) {
        this.show(setup, {
          ...shown,
          note: 'Waiting for your browser',
          page,
          actions: [CANCEL],
        });
      }
    };
    try {
      await step({
        renew: false,
        signal: AbortSignal.any([
          wait.signal,
          AbortSignal.timeout(SIGN_IN_TIMEOUT_MS),
        ]),
        open: async (url) => {
          show(url);
          await this.openPage(url);
        },
        waits: () => show(null),
      });
    } finally {
      setup.waits.delete(row);
    }
  }

  private async inTurn<T>(id: string, work: () => Promise<T>): Promise<T> {
    const before = this.turns.get(id) ?? Promise.resolve();
    const mine = before.catch(() => undefined).then(work);
    this.turns.set(id, mine);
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

function idOf(known: KnownLogin): string {
  return known.login?.id ?? known.agent!;
}

function titleOf(known: KnownLogin): string {
  return known.login === null ? known.title : known.login.title;
}

function waitsFor(
  offer: LoginOffer,
  own: SetupAction[],
): Partial<SetupRow> & Pick<SetupRow, 'state'> {
  switch (offer.kind) {
    case 'ask':
      return {
        state: 'needs-you',
        note: offer.why ?? 'One sign-in here serves every server.',
        actions: [
          { kind: 'grant', label: offer.button },
          ...own.map(() => SIGN_IN_THERE),
        ],
      };
    case 'unavailable':
      return {
        state: 'needs-you',
        note: offer.reason,
        fix: offer.fix,
        actions: own.length > 0 ? own : [RETRY],
      };
    case 'ready':
      return {
        state: 'needs-you',
        note: 'The last sign-in was not finished.',
        actions: [RETRY, ...own],
      };
  }
}

function ownRow(id: string, title: string): SetupRow {
  return {
    ...BLANK,
    id,
    title,
    state: 'done',
    note: 'Signed in on this server.',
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
