import { randomUUID } from 'node:crypto';

import {
  type AddMachineInput,
  type AddMachineResult,
  type Machine,
  MACHINE_PROTOCOL,
  type MachineArchive,
  type MachineIdentity,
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
import type { MachineRelay, MachineRelayDeps } from './machine-relay';
import {
  type MachineSsh,
  NoAnswerError,
  SshError,
  sshWords,
  type Tunnel,
} from './ssh';

/** How often a connected machine is asked whether it still answers. */
export const CHECK_EVERY_MS = 15_000;
/** Silence after which the list says so. */
export const SILENCE_MS = 30_000;
/** A machine that does not answer is tried this rarely in the end. */
const MAX_RETRY_MS = 60_000;
const TICK_MS = 5_000;

const OFF = 'Remote work is off in Settings → General.';
const REMOVED = 'This machine is not in the list any more.';
const NO_GIT_IDENTITY =
  'Set your git name and email on this machine. Until then Geniro there cannot commit what an agent left unfinished, and keeps every copy it is in.';
/** Asks for both, so the command is pasted as it stands. */
const SET_GIT_IDENTITY =
  'printf "Name: "; read -r name; printf "Email: "; read -r email; git config --global user.name "$name" && git config --global user.email "$email"';

export interface MachinesDeps {
  /** Whether `Remote work (experimental)` is on. */
  enabled: () => boolean;
  machines: () => Machine[];
  save: (machines: Machine[]) => void;
  ssh: MachineSsh;
  /** The port of this Mac the machine's window asks. */
  relay: (machineId: string, deps: MachineRelayDeps) => Promise<MachineRelay>;
  /** Which Geniro answers behind the tunnel; sends nothing of the user's. */
  identity: (tunnel: Tunnel) => Promise<MachineIdentity>;
  session: {
    /** Whether the window of this machine is already let in. */
    holds: (machineId: string, localPort: number) => Promise<boolean>;
    keep: (
      machineId: string,
      localPort: number,
      token: string,
    ) => Promise<void>;
    /** Removes the session of this token, and no other that took its place. */
    takeBack: (machineId: string, token: string) => Promise<void>;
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
  log: (message: string) => void;
  now?: () => number;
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
  lastAnswerAt: number | null;
  failures: number;
  nextTryAt: number;
  connecting: Promise<void> | null;
  opening: Promise<void> | null;
  /** Ends every step still under way when the machine is removed or remote work is turned off. */
  readonly work: AbortController;
}

/** The machines of the user's own: their list, whether each answers, and their windows. */
export class MachinesService {
  private readonly live = new Map<string, Live>();
  private readonly now: () => number;
  private timer: NodeJS.Timeout | null = null;
  private adding = new AbortController();

  constructor(private readonly deps: MachinesDeps) {
    this.now = deps.now ?? Date.now;
  }

  /** Follows the switch: checks run only while it is on, and turning it off cuts every tunnel. */
  sync(): void {
    if (this.deps.enabled()) {
      if (this.timer === null) {
        this.timer = setInterval(() => this.tick(), TICK_MS);
        this.timer.unref();
        this.tick();
      }
      return;
    }
    this.stop();
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.adding.abort(new Error(OFF));
    this.adding = new AbortController();
    for (const id of [...this.live.keys()]) {
      this.drop(id, OFF);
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
    return this.deps.enabled()
      ? this.deps.machines().map((machine) => this.view(machine))
      : [];
  }

  async add(input: AddMachineInput): Promise<AddMachineResult> {
    this.requireEnabled();
    const { signal } = this.adding;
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
    void this.connect(machine).catch(() => undefined);
    return { ok: true, machine: this.view(machine) };
  }

  async remove(id: string): Promise<void> {
    const opening = this.live.get(id)?.opening;
    this.drop(id, REMOVED);
    this.deps.save(this.deps.machines().filter((machine) => machine.id !== id));
    // A session it was about to store must be forgotten too.
    await opening?.catch(() => undefined);
    await this.deps.session.forget(id);
    this.deps.changed();
  }

  /** Opens the machine's window, or throws the sentence that says why it cannot. */
  async open(id: string): Promise<void> {
    this.requireEnabled();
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
    const relay = await this.relayOf(machine, live);
    this.requireReady(live);
    const paired = await this.deps.session.holds(machine.id, relay.port);
    this.requireReady(live);
    if (paired) {
      await this.deps.windows.open(machine, relay.port, signal);
      return;
    }
    const pairing = readPairing(
      await this.deps.ssh.run(
        machine.address,
        `geniro pair --json --device ${remoteQuote(this.deps.deviceLabel)}`,
        signal,
      ),
    );
    this.accept(machine, live, pairing);
    this.requireReady(live);
    const { sessionToken } = pairing;
    try {
      await this.deps.session.keep(machine.id, relay.port, sessionToken);
      this.requireReady(live);
      await this.deps.windows.open(machine, relay.port, signal);
    } catch (error) {
      if (signal.aborted) {
        await this.deps.session.takeBack(machine.id, sessionToken);
      }
      throw error;
    }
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

  private requireEnabled(): void {
    if (!this.deps.enabled()) {
      throw new Error(OFF);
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
    if (live.tunnel === tunnel) {
      this.accept(machine, live, identity);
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
        throw new SshError(service.problem ?? 'Geniro is starting there.');
      }
      if (!this.accept(machine, live, service.identity, false)) {
        this.retryLater(live);
        return;
      }
      const tunnel = await this.deps.ssh.tunnel(
        machine.address,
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
      await this.deps.ssh.run(address, 'geniro status --json', signal),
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
      const unsigned = identity.needsGitIdentity === true;
      this.set(live, {
        status: 'ready',
        version: identity.version,
        problem: unsigned ? NO_GIT_IDENTITY : null,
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

  private silent(live: Live, failure: SshError): void {
    live.tunnel?.close();
    live.tunnel = null;
    this.set(live, {
      status: 'no-answer',
      problem: failure instanceof NoAnswerError ? null : failure.message,
      fix: failure.fix,
      silentSince:
        live.silentSince ??
        new Date(live.lastAnswerAt ?? this.now()).toISOString(),
    });
  }

  private retryLater(live: Live): void {
    live.failures += 1;
    live.nextTryAt =
      this.now() +
      Math.min(CHECK_EVERY_MS * 2 ** (live.failures - 1), MAX_RETRY_MS);
  }

  private set(live: Live, change: Partial<Live>): void {
    const before = JSON.stringify(publicPart(live));
    Object.assign(live, change);
    if (JSON.stringify(publicPart(live)) !== before) {
      this.deps.changed();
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
      lastAnswerAt: null,
      failures: 0,
      nextTryAt: 0,
      connecting: null,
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

function failureOf(error: unknown): SshError {
  return error instanceof SshError
    ? error
    : new SshError(error instanceof Error ? error.message : String(error));
}

/** One argument for the shell of the other machine. */
function remoteQuote(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}
