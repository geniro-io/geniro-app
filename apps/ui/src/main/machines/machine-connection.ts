import type { Socket } from 'node:net';

import {
  type Machine,
  MACHINE_PROTOCOL,
  type MachineIdentity,
  type MachineLink,
  type MachinePairing,
  type MachineStatus,
  type MachineView,
  serverInstallCommand,
  serverInstallFromSource,
} from '../../shared/machines';
import { isNewerVersion } from '../../shared/version';
import {
  type MachineStatusAnswer,
  readPairing,
  readStatus,
} from './machine-answers';
import type { MachineRelay, MachineRelayDeps } from './machine-relay';
import { MachineUpdate } from './machine-update';
import {
  MachineError,
  type MachineWay,
  NoAnswerError,
  type Tunnel,
} from './machine-way';

/** How often a connected machine is asked whether it still answers. */
export const CHECK_EVERY_MS = 15_000;
/** Silence after which the list says so. */
export const SILENCE_MS = 30_000;
/** A machine that does not answer is tried this rarely in the end. */
const MAX_RETRY_MS = 60_000;

const SIGNED_OUT =
  'This Mac was signed out there. Open this machine to sign in again.';
const TOO_OLD = 'Geniro there is too old for this app. Your chats stay there.';
const APP_TOO_OLD =
  'Geniro there is newer than this app. Update Geniro on this Mac.';

export interface HeldSession {
  token: string;
  accepted: boolean;
}

/** What a connection to any machine needs of the app. */
export interface ConnectionHost {
  /** The port of this Mac the machine's window asks. */
  relay: (machineId: string, deps: MachineRelayDeps) => Promise<MachineRelay>;
  /** Which Geniro answers behind the tunnel; sends nothing of the user's. */
  identity: (tunnel: Tunnel) => Promise<MachineIdentity>;
  session: {
    /** The session kept for this machine and whether the machine still takes it; null when none is kept. */
    held: (machineId: string, localPort: number) => Promise<HeldSession | null>;
    keep: (
      machineId: string,
      localPort: number,
      token: string,
    ) => Promise<void>;
    /** The session goes and everything else the machine's page keeps stays. */
    signOut: (machineId: string) => Promise<void>;
    forget: (machineId: string) => Promise<void>;
  };
  /** How this Mac is named in the machine's list of devices. */
  deviceLabel: string;
  appVersion: string;
  changed: () => void;
  /** Something the daemon starts and follows chats by changed. */
  linked: () => void;
  log: (message: string) => void;
  now?: () => number;
}

export interface ConnectionDeps extends ConnectionHost {
  way: MachineWay;
  /** Another Geniro answers there, or one this app cannot talk to. */
  refused: () => void;
}

interface Live {
  status: Exclude<MachineStatus, 'updating'>;
  version: string | null;
  problem: string | null;
  fix: string | null;
  silentSince: string | null;
  tunnel: Tunnel | null;
  relay: MachineRelay | null;
  /** The session the machine takes, once it was asked. */
  session: string | null;
  /** The machine refused the session it once gave: only the user's press asks for another. */
  signedOut: boolean;
  /** Set while the daemon cannot share chats with it: said in the list, and nothing is closed for it. */
  apart: Pick<Live, 'status' | 'problem' | 'fix'> | null;
  lastAnswerAt: number | null;
  failures: number;
  nextTryAt: number;
  connecting: Promise<void> | null;
  entering: Promise<void> | null;
  opening: Promise<void> | null;
  /** Ends every step still under way when the machine is removed or the app closes. */
  readonly work: AbortController;
}

/** What the `geniro` of a machine says of its service. */
export async function askStatus(
  way: MachineWay,
  signal: AbortSignal,
): Promise<MachineStatusAnswer> {
  return readStatus(await way.run('geniro status --json', { signal }));
}

/** The life of the connection to one machine: its tunnel, its session and what it last said. */
export class MachineConnection {
  private readonly now: () => number;
  private readonly update: MachineUpdate;
  private given: string | null = null;
  private readonly live: Live = {
    status: 'unchecked',
    version: null,
    problem: null,
    fix: null,
    silentSince: null,
    tunnel: null,
    relay: null,
    session: null,
    signedOut: false,
    apart: null,
    lastAnswerAt: null,
    failures: 0,
    nextTryAt: 0,
    connecting: null,
    entering: null,
    opening: null,
    work: new AbortController(),
  };

  constructor(
    private readonly machine: Machine,
    private readonly deps: ConnectionDeps,
  ) {
    this.now = deps.now ?? Date.now;
    this.update = new MachineUpdate({
      way: deps.way,
      appVersion: deps.appVersion,
      signal: this.live.work.signal,
      changed: deps.changed,
      log: (message) => deps.log(`machine ${machine.id}: ${message}`),
      now: this.now,
    });
  }

  view(): Omit<MachineView, keyof Machine> {
    const shown = publicPart(this.live);
    if (this.update.isRunning()) {
      return {
        ...shown,
        status: 'updating',
        problem: null,
        fix: null,
        silentSince: null,
      };
    }
    const failed = this.update.failed();
    return failed !== null &&
      (shown.problem === null || shown.status === 'needs-update')
      ? { ...shown, ...failed }
      : shown;
  }

  /** What the daemon starts and follows chats there by. */
  link(): Omit<MachineLink, 'id' | 'name' | 'geniroId'> {
    const state = linkStateOf(this.live);
    const open = state === 'ready';
    return {
      state,
      silentSince: this.live.silentSince,
      port: open ? (this.live.relay?.port ?? null) : null,
      session: open ? this.live.session : null,
    };
  }

  /** Reaches the machine, signs in to it and hands `show` the port its page is asked at. One at a time. */
  open(
    show: (localPort: number, signal: AbortSignal) => Promise<void>,
  ): Promise<void> {
    this.live.opening ??= this.openOnce(show)
      .catch((error: unknown) => {
        this.live.work.signal.throwIfAborted();
        throw error;
      })
      .finally(() => {
        this.live.opening = null;
      });
    return this.live.opening;
  }

  private async openOnce(
    show: (localPort: number, signal: AbortSignal) => Promise<void>,
  ): Promise<void> {
    if (this.live.status !== 'ready' || this.live.tunnel?.isOpen() !== true) {
      await this.connect();
    }
    this.requireReady();
    await this.enter(true);
    const relay = await this.relayOf();
    this.requireReady();
    await show(relay.port, this.live.work.signal);
  }

  /** A connection to a port of the machine's own `localhost`; null while the machine does not answer. */
  dial(port: number): Socket | null {
    const { status, tunnel } = this.live;
    return status === 'ready' && tunnel?.isOpen() === true
      ? tunnel.dial(port)
      : null;
  }

  /** The daemon's word on whether chats can be shared, for a machine it is told answers. */
  shares(chats: boolean): void {
    if (linkStateOf(this.live) === 'ready') {
      this.set({ apart: chats ? null : this.tooFarApart() });
    }
  }

  /** The Mac woke up or changed networks: the next tick asks at once. */
  hurry(): void {
    this.live.nextTryAt = 0;
  }

  /** Judges the silence, and asks again when it is time. */
  tick(): void {
    const { live } = this;
    const now = this.now();
    if (
      live.status === 'ready' &&
      live.lastAnswerAt !== null &&
      now - live.lastAnswerAt >= SILENCE_MS
    ) {
      this.silent(
        new NoAnswerError(`Nothing answers at ${this.machine.address}.`),
      );
    }
    if (now < live.nextTryAt || live.connecting !== null) {
      return;
    }
    if (live.tunnel?.isOpen() === true) {
      live.nextTryAt = now + CHECK_EVERY_MS;
      void this.check(live.tunnel);
    } else {
      this.start();
    }
  }

  /**
   * The whole way in, taken once and left again: the tunnel, who answers behind
   * it and the sign-in. Answers the session it was given, for {@link start}.
   */
  async prove(): Promise<string> {
    const { signal } = this.live.work;
    const service = await askStatus(this.deps.way, signal);
    if (service.identity === null) {
      throw new MachineError(
        service.problem ?? 'Geniro is starting there. Try again in a moment.',
      );
    }
    this.requireOurs(service.identity);
    const tunnel = await this.deps.way.tunnel(
      service.port,
      () => undefined,
      signal,
    );
    try {
      this.requireOurs(await this.deps.identity(tunnel));
    } finally {
      tunnel.close();
    }
    return (await this.pair()).sessionToken;
  }

  private requireOurs(identity: MachineIdentity): void {
    const refusal = this.refusalOf(identity);
    if (refusal !== null) {
      throw new MachineError(refusal.problem ?? '', refusal.fix);
    }
  }

  /** One attempt whose failure the machine's state tells; `session` is one the machine gave already. */
  start(session: string | null = null): void {
    this.given = session;
    void this.connect().catch(() => undefined);
  }

  /** Ends everything; resolves once no step under way can store anything more. */
  async end(reason: string): Promise<void> {
    const { opening, entering, work, relay, tunnel } = this.live;
    work.abort(new Error(reason));
    relay?.close();
    tunnel?.close();
    await Promise.allSettled([opening, entering]);
  }

  /** The machine lets this Mac in: with the session kept for it, or with a new one asked for over SSH. One at a time. */
  private async enter(pressed: boolean): Promise<void> {
    await this.live.entering?.catch(() => undefined);
    if (this.live.entering !== null) {
      return this.live.entering;
    }
    this.live.entering = this.enterOnce(pressed).finally(() => {
      this.live.entering = null;
    });
    return this.live.entering;
  }

  private async enterOnce(pressed: boolean): Promise<void> {
    const relay = await this.relayOf();
    this.requireReady();
    const { given } = this;
    if (given !== null) {
      this.given = null;
      await this.keep(given, relay.port);
      return;
    }
    const held = await this.deps.session.held(this.machine.id, relay.port);
    this.requireReady();
    if (held?.accepted === true) {
      this.setSession(held.token, false);
      return;
    }
    if (held !== null && !pressed) {
      this.setSession(null, true);
      return;
    }
    const pairing = await this.pair();
    this.accept(pairing);
    this.requireReady();
    await this.keep(pairing.sessionToken, relay.port);
  }

  private async pair(): Promise<MachinePairing> {
    const accessId = this.deps.way.accessId ?? this.machine.id;
    return readPairing(
      await this.deps.way.run(
        `geniro pair --json --device ${remoteQuote(this.deps.deviceLabel)} --access ${accessId}`,
        { signal: this.live.work.signal },
      ),
    );
  }

  private async keep(token: string, port: number): Promise<void> {
    await this.deps.session.keep(this.machine.id, port, token);
    this.requireReady();
    this.setSession(token, false);
  }

  private setSession(session: string | null, signedOut: boolean): void {
    this.set({
      session,
      signedOut,
      ...(signedOut ? { problem: SIGNED_OUT, fix: null } : {}),
      ...(this.live.signedOut && !signedOut ? { problem: null } : {}),
    });
  }

  /** Without a press: chats there go on, and can be started, with the machine's window never opened. */
  private enterQuietly(): void {
    void this.enter(false).catch((error: unknown) => {
      if (!this.live.work.signal.aborted) {
        this.deps.log(
          `machine ${this.machine.id}: ${failureOf(error).message}`,
        );
      }
    });
  }

  private async relayOf(): Promise<MachineRelay> {
    if (this.live.relay !== null) {
      return this.live.relay;
    }
    const relay = await this.deps.relay(this.machine.id, {
      tunnel: () =>
        this.live.status === 'ready' && this.live.tunnel?.isOpen() === true
          ? this.live.tunnel
          : null,
      admits: (identity) => this.accept(identity),
    });
    if (this.live.work.signal.aborted) {
      relay.close();
    } else {
      this.live.relay = relay;
    }
    return relay;
  }

  private requireReady(): void {
    this.live.work.signal.throwIfAborted();
    if (this.live.status !== 'ready') {
      throw new Error(this.live.problem ?? 'This machine does not answer.');
    }
  }

  private async check(tunnel: Tunnel): Promise<void> {
    let identity: MachineIdentity;
    try {
      identity = await this.deps.identity(tunnel);
    } catch {
      // One lost answer is not silence: the tick judges it by the clock.
      return;
    }
    if (this.live.tunnel === tunnel && this.accept(identity)) {
      this.enterQuietly();
    }
  }

  /** One attempt at a time per machine; a press joins the one under way. */
  private connect(): Promise<void> {
    this.live.connecting ??= this.connectOnce().finally(() => {
      this.live.connecting = null;
    });
    return this.live.connecting;
  }

  private async connectOnce(): Promise<void> {
    const { signal } = this.live.work;
    if (this.live.status === 'unchecked') {
      this.set({ status: 'connecting' });
    }
    try {
      const service = await askStatus(this.deps.way, signal);
      signal.throwIfAborted();
      if (service.identity === null) {
        throw new MachineError(service.problem ?? 'Geniro is starting there.');
      }
      if (!this.accept(service.identity, false)) {
        this.retryLater();
        return;
      }
      const tunnel = await this.deps.way.tunnel(
        service.port,
        () => {
          if (this.live.tunnel === tunnel) {
            this.live.tunnel = null;
            this.live.nextTryAt = 0;
          }
        },
        signal,
      );
      try {
        const identity = await this.deps.identity(tunnel);
        signal.throwIfAborted();
        if (!this.accept(identity)) {
          tunnel.close();
          this.retryLater();
          return;
        }
      } catch (error) {
        tunnel.close();
        throw error;
      }
      this.live.tunnel = tunnel;
      this.live.failures = 0;
      this.live.nextTryAt = this.now() + CHECK_EVERY_MS;
      this.enterQuietly();
    } catch (error) {
      signal.throwIfAborted();
      const failure = failureOf(error);
      this.deps.log(`machine ${this.machine.id}: ${failure.message}`);
      this.retryLater();
      const quiet =
        this.live.lastAnswerAt === null ||
        this.now() - this.live.lastAnswerAt >= SILENCE_MS;
      if (quiet || this.live.status !== 'ready') {
        this.silent(failure);
      }
      throw failure;
    }
  }

  /**
   * Whether this is the Geniro that was added, speaking the language this app
   * speaks. Anything else loses its window and its tunnel at once.
   */
  private accept(identity: MachineIdentity, answered = true): boolean {
    if (this.live.work.signal.aborted) {
      return false;
    }
    const refusal = this.refusalOf(identity);
    if (refusal !== null) {
      this.deps.refused();
      this.live.tunnel?.close();
      this.live.tunnel = null;
      this.set({
        ...refusal,
        version: identity.version,
        silentSince: null,
      });
      if (refusal.status !== 'other-geniro') {
        this.update.follow(identity.version, { atOnce: true });
      }
      return false;
    }
    if (answered) {
      this.live.lastAnswerAt = this.now();
      this.set({
        status: 'ready',
        version: identity.version,
        problem: this.live.signedOut ? SIGNED_OUT : null,
        fix: null,
        silentSince: null,
      });
    }
    this.update.follow(identity.version, {
      atOnce: this.live.apart?.status === 'needs-update',
    });
    return true;
  }

  private refusalOf({
    geniroId,
    protocol,
  }: MachineIdentity): Pick<Live, 'status' | 'problem' | 'fix'> | null {
    if (geniroId !== this.machine.geniroId) {
      return {
        status: 'other-geniro',
        problem:
          'Another Geniro answers at this address, so nothing was sent to it. If you set the machine up again, remove it here and add it.',
        fix: null,
      };
    }
    if (protocol < MACHINE_PROTOCOL) {
      return {
        status: 'needs-update',
        ...this.updateByHand(),
      };
    }
    if (protocol > MACHINE_PROTOCOL) {
      return {
        status: 'app-needs-update',
        problem: APP_TOO_OLD,
        fix: null,
      };
    }
    return null;
  }

  /** The command installs this app's version, so a newer Geniro there is never told to take it. */
  private tooFarApart(): Pick<Live, 'status' | 'problem' | 'fix'> {
    return this.live.version !== null &&
      isNewerVersion(this.live.version, this.deps.appVersion)
      ? { status: 'app-needs-update', problem: APP_TOO_OLD, fix: null }
      : { status: 'needs-update', ...this.updateByHand() };
  }

  private updateByHand(): Pick<Live, 'problem' | 'fix'> {
    const install = serverInstallCommand(this.deps.appVersion);
    if (install === null) {
      return {
        problem: TOO_OLD,
        fix: serverInstallFromSource(this.machine.address),
      };
    }
    const { message, fix } = this.deps.way.asks(TOO_OLD, install);
    return { problem: message, fix };
  }

  private silent(failure: MachineError): void {
    this.live.tunnel?.close();
    this.live.tunnel = null;
    this.set({
      status: 'no-answer',
      problem: failure instanceof NoAnswerError ? null : failure.message,
      fix: failure.fix,
      silentSince:
        this.live.silentSince ??
        (this.live.lastAnswerAt === null
          ? null
          : new Date(this.live.lastAnswerAt).toISOString()),
    });
  }

  private retryLater(): void {
    this.live.failures += 1;
    this.live.nextTryAt =
      this.now() +
      Math.min(CHECK_EVERY_MS * 2 ** (this.live.failures - 1), MAX_RETRY_MS);
  }

  private set(change: Partial<Live>): void {
    const shown = JSON.stringify(publicPart(this.live));
    const linked = JSON.stringify(linkPart(this.live));
    Object.assign(this.live, change);
    if (JSON.stringify(publicPart(this.live)) !== shown) {
      this.deps.changed();
    }
    if (JSON.stringify(linkPart(this.live)) !== linked) {
      this.deps.linked();
    }
  }
}

function publicPart(live: Live) {
  const { status, version, problem, fix, silentSince } = live;
  const apart = linkStateOf(live) === 'ready' ? live.apart : null;
  return { status, version, problem, fix, silentSince, ...apart };
}

function linkPart(live: Live) {
  const { session, silentSince } = live;
  return { state: linkStateOf(live), session, silentSince };
}

function linkStateOf(live: Live): MachineLink['state'] {
  switch (live.status) {
    case 'unchecked':
    case 'connecting':
      return 'connecting';
    case 'no-answer':
    case 'other-geniro':
      return 'no-answer';
    case 'needs-update':
    case 'app-needs-update':
      return 'needs-update';
    case 'ready':
      if (live.signedOut) {
        return 'no-answer';
      }
      return live.session === null ? 'connecting' : 'ready';
  }
}

export function failureOf(error: unknown): MachineError {
  return error instanceof MachineError
    ? error
    : new MachineError(error instanceof Error ? error.message : String(error));
}

/** One argument for the shell of the other machine. */
function remoteQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}
