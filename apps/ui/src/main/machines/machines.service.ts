import { randomUUID } from 'node:crypto';

import { IPC } from '../../shared/contracts';
import {
  type AddMachineInput,
  type AddMachineResult,
  type FolderMethod,
  type Machine,
  MACHINE_PROTOCOL,
  type MachineArchive,
  type MachineIdentity,
  type MachineLink,
  type MachineStatus,
  type MachineView,
  MAX_MACHINES,
  parseSshAddress,
} from '../../shared/machines';
import {
  type MachineStatusAnswer,
  readPairing,
  readStatus,
} from './machine-answers';
import { callBridge } from './machine-bridge';
import type { MachineRelay, MachineRelayDeps } from './machine-relay';
import {
  MachineError,
  type MachineWay,
  NoAnswerError,
  type Tunnel,
} from './machine-way';
import { sshWords } from './own-server/ssh-way';

/** How often a connected machine is asked whether it still answers. */
export const CHECK_EVERY_MS = 15_000;
/** Silence after which the list says so. */
export const SILENCE_MS = 30_000;
/** A machine that does not answer is tried this rarely in the end. */
const MAX_RETRY_MS = 60_000;
const TICK_MS = 5_000;

const CLOSING = 'Geniro is closing.';
const REMOVED = 'This machine is not in the list any more.';
const SIGNED_OUT =
  'This Mac was signed out there. Open this machine to sign in again.';
const NO_GIT_IDENTITY =
  'Set your git name and email on this machine. Until then Geniro cannot commit unfinished work there, and keeps the copy that holds it.';
/** Asks for both, so the command is pasted as it stands. */
const SET_GIT_IDENTITY =
  'printf "Name: "; read -r name; printf "Email: "; read -r email; git config --global user.name "$name" && git config --global user.email "$email"';

export interface MachinesDeps {
  machines: () => Machine[];
  save: (machines: Machine[]) => void;
  way: (address: string) => MachineWay;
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
    forget: (machineId: string) => Promise<void>;
  };
  windows: {
    open: (
      machine: Machine,
      localPort: number,
      signal: AbortSignal,
    ) => Promise<void>;
    close: (machineId: string) => void;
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

export interface HeldSession {
  token: string;
  accepted: boolean;
}

interface Live {
  status: MachineStatus;
  version: string | null;
  problem: string | null;
  fix: string | null;
  silentSince: string | null;
  arch: MachineArchive | null;
  tunnel: Tunnel | null;
  relay: MachineRelay | null;
  /** The session the machine takes, once it was asked. */
  session: string | null;
  /** The machine refused the session it once gave: only the user's press asks for another. */
  signedOut: boolean;
  lastAnswerAt: number | null;
  failures: number;
  nextTryAt: number;
  connecting: Promise<void> | null;
  entering: Promise<void> | null;
  opening: Promise<void> | null;
  /** Ends every step still under way when the machine is removed or the app closes. */
  readonly work: AbortController;
}

/** The machines of the user's own: their list, whether each answers, and their windows. */
export class MachinesService {
  private readonly live = new Map<string, Live>();
  private readonly now: () => number;
  private timer: NodeJS.Timeout | null = null;
  private readonly closing = new AbortController();

  constructor(private readonly deps: MachinesDeps) {
    this.now = deps.now ?? Date.now;
  }

  start(): void {
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.timer.unref();
    this.tick();
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.closing.abort(new Error(CLOSING));
    for (const id of [...this.live.keys()]) {
      this.drop(id, CLOSING);
    }
  }

  /** The Mac woke up or changed networks: ask every machine at once. */
  checkNow(): void {
    for (const live of this.live.values()) {
      live.nextTryAt = 0;
    }
    if (this.timer !== null) {
      this.tick();
    }
  }

  list(): MachineView[] {
    return this.deps.machines().map((machine) => this.view(machine));
  }

  /** What the daemon starts and follows chats there by. */
  links(): MachineLink[] {
    return this.deps.machines().map(({ id, name, geniroId }) => {
      const live = this.liveOf(id);
      const state = linkStateOf(live);
      const open = state === 'ready';
      return {
        id,
        name,
        geniroId,
        state,
        silentSince: live.silentSince,
        port: open ? (live.relay?.port ?? null) : null,
        session: open ? live.session : null,
      };
    });
  }

  /** Asks the machine about a folder it holds; `guest` when a device paired with this Mac asked. */
  async call(
    id: string,
    method: FolderMethod,
    args: readonly unknown[],
    guest: boolean,
  ): Promise<unknown> {
    const machine = this.links().find((known) => known.id === id);
    if (machine === undefined) {
      throw new Error(REMOVED);
    }
    const { name, port, session } = machine;
    if (port === null || session === null) {
      throw new Error(`${name} does not answer.`);
    }
    return callBridge({ port, session }, IPC[method], args, guest).catch(
      (error: unknown) => {
        throw new Error(`${name}: ${failureOf(error).message}`, {
          cause: error,
        });
      },
    );
  }

  async add(input: AddMachineInput): Promise<AddMachineResult> {
    const { signal } = this.closing;
    const refuse = (problem: string, fix: string | null = null) =>
      ({ ok: false, problem, fix }) as const;
    if (parseSshAddress(input.address) === null) {
      return refuse(
        'This is not an SSH address. Write it as you would after ssh, such as you@server.',
      );
    }
    if (this.deps.machines().length >= MAX_MACHINES) {
      return refuse(`The list holds ${MAX_MACHINES} machines at most.`);
    }
    let service: MachineStatusAnswer;
    try {
      service = await this.askService(input.address, signal);
    } catch (error) {
      signal.throwIfAborted();
      const { message, fix } = failureOf(error);
      return refuse(message, fix);
    }
    signal.throwIfAborted();
    if (service.identity === null) {
      return refuse(
        service.problem ?? 'Geniro is starting there. Try again in a moment.',
      );
    }
    const { geniroId } = service.identity;
    const same = this.deps
      .machines()
      .find((machine) => machine.geniroId === geniroId);
    if (same !== undefined) {
      return refuse(`This machine is already in the list as ${same.name}.`);
    }
    const machine: Machine = {
      id: randomUUID(),
      name: input.name,
      address: input.address,
      geniroId,
    };
    this.deps.save([...this.deps.machines(), machine]);
    this.deps.linked();
    void this.connect(machine).catch(() => undefined);
    return { ok: true, machine: this.view(machine) };
  }

  async remove(id: string): Promise<void> {
    const { opening, entering } = this.live.get(id) ?? {};
    this.drop(id, REMOVED);
    this.deps.save(this.deps.machines().filter((machine) => machine.id !== id));
    this.deps.linked();
    // A session it was about to store must be forgotten too.
    await Promise.allSettled([opening, entering]);
    await this.deps.session.forget(id);
    this.deps.changed();
  }

  /** Opens the machine's window, or throws the sentence that says why it cannot. */
  async open(id: string): Promise<void> {
    const machine = this.deps.machines().find((known) => known.id === id);
    if (machine === undefined) {
      throw new Error(REMOVED);
    }
    const live = this.liveOf(id);
    live.opening ??= this.openOnce(machine, live)
      .catch((error: unknown) => {
        live.work.signal.throwIfAborted();
        throw error;
      })
      .finally(() => {
        live.opening = null;
      });
    return live.opening;
  }

  private async openOnce(machine: Machine, live: Live): Promise<void> {
    const { signal } = live.work;
    if (live.status !== 'ready' || live.tunnel?.isOpen() !== true) {
      await this.connect(machine);
    }
    this.requireReady(live);
    await this.enter(machine, live, true);
    const relay = await this.relayOf(machine, live);
    this.requireReady(live);
    await this.deps.windows.open(machine, relay.port, signal);
  }

  /** The machine lets this Mac in: with the session kept for it, or with a new one asked for over SSH. One at a time. */
  private async enter(
    machine: Machine,
    live: Live,
    pressed: boolean,
  ): Promise<void> {
    await live.entering?.catch(() => undefined);
    if (live.entering !== null) {
      return live.entering;
    }
    live.entering = this.enterOnce(machine, live, pressed).finally(() => {
      live.entering = null;
    });
    return live.entering;
  }

  private async enterOnce(
    machine: Machine,
    live: Live,
    pressed: boolean,
  ): Promise<void> {
    const { signal } = live.work;
    const relay = await this.relayOf(machine, live);
    this.requireReady(live);
    const held = await this.deps.session.held(machine.id, relay.port);
    this.requireReady(live);
    if (held?.accepted === true) {
      this.setSession(live, held.token, false);
      return;
    }
    if (held !== null && !pressed) {
      this.setSession(live, null, true);
      return;
    }
    const pairing = readPairing(
      await this.deps
        .way(machine.address)
        .run(
          `geniro pair --json --device ${remoteQuote(this.deps.deviceLabel)}`,
          { signal },
        ),
    );
    this.accept(machine, live, pairing);
    this.requireReady(live);
    await this.deps.session.keep(machine.id, relay.port, pairing.sessionToken);
    this.requireReady(live);
    this.setSession(live, pairing.sessionToken, false);
  }

  private setSession(
    live: Live,
    session: string | null,
    signedOut: boolean,
  ): void {
    this.set(live, {
      session,
      signedOut,
      ...(signedOut ? { problem: SIGNED_OUT, fix: null } : {}),
      ...(live.signedOut && !signedOut ? { problem: null } : {}),
    });
  }

  /** Without a press: chats there go on, and can be started, with the machine's window never opened. */
  private enterQuietly(machine: Machine, live: Live): void {
    void this.enter(machine, live, false).catch((error: unknown) => {
      if (!live.work.signal.aborted) {
        this.deps.log(`machine ${machine.id}: ${failureOf(error).message}`);
      }
    });
  }

  private async relayOf(machine: Machine, live: Live): Promise<MachineRelay> {
    if (live.relay !== null) {
      return live.relay;
    }
    const relay = await this.deps.relay(machine.id, {
      tunnel: () =>
        live.status === 'ready' && live.tunnel?.isOpen() === true
          ? live.tunnel
          : null,
      admits: (identity) => this.accept(machine, live, identity),
    });
    if (live.work.signal.aborted) {
      relay.close();
    } else {
      live.relay = relay;
    }
    return relay;
  }

  private requireReady(live: Live): void {
    live.work.signal.throwIfAborted();
    if (live.status !== 'ready') {
      throw new Error(live.problem ?? 'This machine does not answer.');
    }
  }

  private drop(id: string, reason: string): void {
    this.deps.windows.close(id);
    const live = this.live.get(id);
    if (live !== undefined) {
      this.live.delete(id);
      live.work.abort(new Error(reason));
      live.relay?.close();
      live.tunnel?.close();
    }
  }

  private tick(): void {
    for (const machine of this.deps.machines()) {
      const live = this.liveOf(machine.id);
      const now = this.now();
      if (
        live.status === 'ready' &&
        live.lastAnswerAt !== null &&
        now - live.lastAnswerAt >= SILENCE_MS
      ) {
        this.silent(
          live,
          new NoAnswerError(`Nothing answers at ${machine.address}.`),
        );
      }
      if (now < live.nextTryAt || live.connecting !== null) {
        continue;
      }
      if (live.tunnel?.isOpen() === true) {
        live.nextTryAt = now + CHECK_EVERY_MS;
        void this.check(machine, live, live.tunnel);
      } else {
        void this.connect(machine).catch(() => undefined);
      }
    }
  }

  private async check(
    machine: Machine,
    live: Live,
    tunnel: Tunnel,
  ): Promise<void> {
    let identity: MachineIdentity;
    try {
      identity = await this.deps.identity(tunnel);
    } catch {
      // One lost answer is not silence: the tick judges it by the clock.
      return;
    }
    if (live.tunnel === tunnel && this.accept(machine, live, identity)) {
      this.enterQuietly(machine, live);
    }
  }

  /** One attempt at a time per machine; a press joins the one under way. */
  private connect(machine: Machine): Promise<void> {
    const live = this.liveOf(machine.id);
    live.connecting ??= this.connectOnce(machine, live).finally(() => {
      live.connecting = null;
    });
    return live.connecting;
  }

  private async connectOnce(machine: Machine, live: Live): Promise<void> {
    const { signal } = live.work;
    if (live.status === 'unchecked') {
      this.set(live, { status: 'connecting' });
    }
    try {
      const service = await this.askService(machine.address, signal);
      signal.throwIfAborted();
      live.arch = service.arch;
      if (service.identity === null) {
        throw new MachineError(service.problem ?? 'Geniro is starting there.');
      }
      if (!this.accept(machine, live, service.identity, false)) {
        this.retryLater(live);
        return;
      }
      const tunnel = await this.deps.way(machine.address).tunnel(
        service.port,
        () => {
          if (live.tunnel === tunnel) {
            live.tunnel = null;
            live.nextTryAt = 0;
          }
        },
        signal,
      );
      try {
        const identity = await this.deps.identity(tunnel);
        signal.throwIfAborted();
        if (!this.accept(machine, live, identity)) {
          tunnel.close();
          this.retryLater(live);
          return;
        }
      } catch (error) {
        tunnel.close();
        throw error;
      }
      live.tunnel = tunnel;
      live.failures = 0;
      live.nextTryAt = this.now() + CHECK_EVERY_MS;
      this.enterQuietly(machine, live);
    } catch (error) {
      signal.throwIfAborted();
      const failure = failureOf(error);
      this.deps.log(`machine ${machine.id}: ${failure.message}`);
      this.retryLater(live);
      const quiet =
        live.lastAnswerAt === null ||
        this.now() - live.lastAnswerAt >= SILENCE_MS;
      if (quiet || live.status !== 'ready') {
        this.silent(live, failure);
      }
      throw failure;
    }
  }

  private async askService(
    address: string,
    signal: AbortSignal,
  ): Promise<MachineStatusAnswer> {
    return readStatus(
      await this.deps.way(address).run('geniro status --json', { signal }),
    );
  }

  /**
   * Whether this is the Geniro that was added, speaking the language this app
   * speaks. Anything else loses its window and its tunnel at once.
   */
  private accept(
    machine: Machine,
    live: Live,
    identity: MachineIdentity,
    answered = true,
  ): boolean {
    if (live.work.signal.aborted) {
      return false;
    }
    const refusal = this.refusalOf(machine, live, identity);
    if (refusal !== null) {
      this.deps.windows.close(machine.id);
      live.tunnel?.close();
      live.tunnel = null;
      this.set(live, {
        ...refusal,
        version: identity.version,
        silentSince: null,
      });
      return false;
    }
    if (answered) {
      live.lastAnswerAt = this.now();
      const unsigned = !live.signedOut && identity.needsGitIdentity === true;
      this.set(live, {
        status: 'ready',
        version: identity.version,
        problem: live.signedOut
          ? SIGNED_OUT
          : unsigned
            ? NO_GIT_IDENTITY
            : null,
        fix: unsigned
          ? `ssh -t ${sshWords(machine.address)} '${SET_GIT_IDENTITY}'`
          : null,
        silentSince: null,
      });
    }
    return true;
  }

  private refusalOf(
    machine: Machine,
    live: Live,
    { geniroId, protocol }: MachineIdentity,
  ): Pick<Live, 'status' | 'problem' | 'fix'> | null {
    if (geniroId !== machine.geniroId) {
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
        problem: 'Geniro there is too old for this app. Your chats stay there.',
        fix: this.updateCommand(machine, live.arch),
      };
    }
    if (protocol > MACHINE_PROTOCOL) {
      return {
        status: 'app-needs-update',
        problem:
          'Geniro there is newer than this app. Update Geniro on this Mac.',
        fix: null,
      };
    }
    return null;
  }

  private updateCommand(
    machine: Machine,
    arch: MachineArchive | null,
  ): string | null {
    const target = parseSshAddress(machine.address);
    if (arch === null || target === null) {
      return null;
    }
    const archive = `geniro-server-${this.deps.appVersion}-linux-${arch}`;
    const port = target.port === null ? '' : `-P ${target.port} `;
    return `scp ${port}${archive}.tar.gz ${target.destination}: && ssh -t ${sshWords(machine.address)} 'tar -xzf ${archive}.tar.gz && ./${archive}/install.sh'`;
  }

  private silent(live: Live, failure: MachineError): void {
    live.tunnel?.close();
    live.tunnel = null;
    this.set(live, {
      status: 'no-answer',
      problem: failure instanceof NoAnswerError ? null : failure.message,
      fix: failure.fix,
      silentSince:
        live.silentSince ??
        (live.lastAnswerAt === null
          ? null
          : new Date(live.lastAnswerAt).toISOString()),
    });
  }

  private retryLater(live: Live): void {
    live.failures += 1;
    live.nextTryAt =
      this.now() +
      Math.min(CHECK_EVERY_MS * 2 ** (live.failures - 1), MAX_RETRY_MS);
  }

  private set(live: Live, change: Partial<Live>): void {
    const shown = JSON.stringify(publicPart(live));
    const linked = JSON.stringify(linkPart(live));
    Object.assign(live, change);
    if (JSON.stringify(publicPart(live)) !== shown) {
      this.deps.changed();
    }
    if (JSON.stringify(linkPart(live)) !== linked) {
      this.deps.linked();
    }
  }

  private liveOf(id: string): Live {
    const known = this.live.get(id);
    if (known !== undefined) {
      return known;
    }
    const live: Live = {
      status: 'unchecked',
      version: null,
      problem: null,
      fix: null,
      silentSince: null,
      arch: null,
      tunnel: null,
      relay: null,
      session: null,
      signedOut: false,
      lastAnswerAt: null,
      failures: 0,
      nextTryAt: 0,
      connecting: null,
      entering: null,
      opening: null,
      work: new AbortController(),
    };
    this.live.set(id, live);
    return live;
  }

  private view(machine: Machine): MachineView {
    return { ...machine, ...publicPart(this.liveOf(machine.id)) };
  }
}

function publicPart({ status, version, problem, fix, silentSince }: Live) {
  return { status, version, problem, fix, silentSince };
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

function failureOf(error: unknown): MachineError {
  return error instanceof MachineError
    ? error
    : new MachineError(error instanceof Error ? error.message : String(error));
}

/** One argument for the shell of the other machine. */
function remoteQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}
