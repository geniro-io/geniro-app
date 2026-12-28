import { randomUUID } from 'node:crypto';

import {
  type AddMachineInput,
  type AddMachineResult,
  type Machine,
  MACHINE_PROTOCOL,
  type MachineIdentity,
  type MachinePairing,
  type MachineServiceStatus,
  type MachineStatus,
  type MachineView,
  MAX_MACHINES,
  parseSshAddress,
} from '../../shared/machines';
import { type MachineSsh, SshError, sshWords, type Tunnel } from './ssh';

/** How often a connected machine is asked whether it still answers. */
export const CHECK_EVERY_MS = 15_000;
/** Silence after which the list says so. */
export const SILENCE_MS = 30_000;
/** A machine that does not answer is tried this rarely in the end. */
const MAX_RETRY_MS = 60_000;
const TICK_MS = 5_000;

export interface MachinesDeps {
  /** Whether `Remote work (experimental)` is on. */
  enabled: () => boolean;
  machines: () => Machine[];
  save: (machines: Machine[]) => void;
  ssh: MachineSsh;
  /** The same port for a machine at every launch: its window's saved data belongs to it. */
  freePort: (machineId: string) => Promise<number>;
  /** Which Geniro answers behind the tunnel; sends nothing of the user's. */
  identity: (localPort: number) => Promise<MachineIdentity>;
  session: {
    /** Whether the window of this machine is already let in. */
    holds: (machineId: string, localPort: number) => Promise<boolean>;
    keep: (
      machineId: string,
      localPort: number,
      token: string,
    ) => Promise<void>;
    forget: (machineId: string) => Promise<void>;
  };
  windows: {
    open: (machine: Machine, localPort: number) => Promise<void>;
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
  arch: string;
  tunnel: Tunnel | null;
  localPort: number | null;
  lastAnswerAt: number | null;
  failures: number;
  nextTryAt: number;
  connecting: Promise<void> | null;
}

/** The machines of the user's own: their list, whether each answers, and their windows. */
export class MachinesService {
  private readonly live = new Map<string, Live>();
  private readonly now: () => number;
  private timer: NodeJS.Timeout | null = null;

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
    for (const [id, live] of this.live) {
      this.deps.windows.close(id);
      live.tunnel?.close();
    }
    this.live.clear();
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
    let service: MachineServiceStatus;
    try {
      service = await this.askService(input.address);
    } catch (error) {
      const { message, fix } = failureOf(error);
      return refuse(message, fix);
    }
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
    this.deps.windows.close(id);
    this.live.get(id)?.tunnel?.close();
    this.live.delete(id);
    this.deps.save(this.deps.machines().filter((machine) => machine.id !== id));
    await this.deps.session.forget(id);
    this.deps.changed();
  }

  /** Opens the machine's window, or throws the sentence that says why it cannot. */
  async open(id: string): Promise<void> {
    this.requireEnabled();
    const machine = this.deps.machines().find((known) => known.id === id);
    if (machine === undefined) {
      throw new Error('This machine is not in the list any more.');
    }
    const live = this.liveOf(id);
    if (live.status !== 'ready' || live.tunnel?.isOpen() !== true) {
      await this.connect(machine);
    }
    const { localPort } = live;
    if (live.status !== 'ready' || localPort === null) {
      throw new Error(live.problem ?? 'This machine does not answer.');
    }
    // Asked again right before the session goes there: the port may have changed hands since the last check.
    const identity = await this.deps.identity(localPort);
    if (!this.accept(machine, live, identity)) {
      throw new Error(live.problem ?? 'This machine does not answer.');
    }
    if (!(await this.deps.session.holds(id, localPort))) {
      const pairing = JSON.parse(
        await this.deps.ssh.run(
          machine.address,
          `geniro pair --json --device ${remoteQuote(this.deps.deviceLabel)}`,
        ),
      ) as MachinePairing;
      if (!this.accept(machine, live, pairing)) {
        throw new Error(live.problem ?? 'This machine does not answer.');
      }
      await this.deps.session.keep(id, localPort, pairing.sessionToken);
    }
    await this.deps.windows.open(machine, localPort);
  }

  private requireEnabled(): void {
    if (!this.deps.enabled()) {
      throw new Error('Remote work is off in Settings → General.');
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
          new SshError(`Nothing answers at ${machine.address}.`),
        );
      }
      if (now < live.nextTryAt || live.connecting !== null) {
        continue;
      }
      if (live.tunnel?.isOpen() === true && live.localPort !== null) {
        live.nextTryAt = now + CHECK_EVERY_MS;
        void this.check(machine, live, live.localPort);
      } else {
        void this.connect(machine).catch(() => undefined);
      }
    }
  }

  private async check(
    machine: Machine,
    live: Live,
    localPort: number,
  ): Promise<void> {
    let identity: MachineIdentity;
    try {
      identity = await this.deps.identity(localPort);
    } catch {
      // One lost answer is not silence: the tick judges it by the clock.
      return;
    }
    if (this.live.get(machine.id) === live) {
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
    if (live.status === 'unchecked') {
      this.set(live, { status: 'connecting' });
    }
    try {
      const service = await this.askService(machine.address);
      live.arch = service.arch;
      if (service.identity === null) {
        throw new SshError(service.problem ?? 'Geniro is starting there.');
      }
      if (!this.accept(machine, live, service.identity, false)) {
        this.retryLater(live);
        return;
      }
      const localPort = await this.deps.freePort(machine.id);
      const tunnel = await this.deps.ssh.tunnel(
        machine.address,
        localPort,
        service.port,
        () => {
          if (live.tunnel === tunnel) {
            live.tunnel = null;
            live.nextTryAt = 0;
          }
        },
      );
      if (this.live.get(machine.id) !== live) {
        tunnel.close();
        return;
      }
      live.tunnel?.close();
      live.tunnel = tunnel;
      live.localPort = localPort;
      if (this.accept(machine, live, await this.deps.identity(localPort))) {
        live.failures = 0;
        live.nextTryAt = this.now() + CHECK_EVERY_MS;
      } else {
        this.retryLater(live);
      }
    } catch (error) {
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

  private async askService(address: string): Promise<MachineServiceStatus> {
    const answer = await this.deps.ssh.run(address, 'geniro status --json');
    try {
      return JSON.parse(answer) as MachineServiceStatus;
    } catch {
      throw new SshError('The geniro command there answered something else.');
    }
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
    const refusal = this.refusalOf(machine, live, identity);
    if (refusal !== null) {
      this.deps.windows.close(machine.id);
      live.tunnel?.close();
      live.tunnel = null;
      this.set(live, { ...refusal, version: identity.version });
      return false;
    }
    if (answered) {
      live.lastAnswerAt = this.now();
      this.set(live, {
        status: 'ready',
        version: identity.version,
        problem: null,
        fix: null,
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
      const archive = `geniro-server-${this.deps.appVersion}-linux-${live.arch}`;
      const { destination, port } = parseSshAddress(machine.address) ?? {
        destination: machine.address,
        port: null,
      };
      return {
        status: 'needs-update',
        problem: 'Geniro there is too old for this app. Your chats stay there.',
        fix: `scp ${port === null ? '' : `-P ${port} `}${archive}.tar.gz ${destination}: && ssh -t ${sshWords(machine.address)} 'tar -xzf ${archive}.tar.gz && ./${archive}/install.sh'`,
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

  private silent(live: Live, failure: SshError): void {
    live.tunnel?.close();
    live.tunnel = null;
    this.set(live, {
      status: 'no-answer',
      problem: failure.message,
      fix: failure.fix,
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
      arch: 'x64',
      tunnel: null,
      localPort: null,
      lastAnswerAt: null,
      failures: 0,
      nextTryAt: 0,
      connecting: null,
    };
    this.live.set(id, live);
    return live;
  }

  private view(machine: Machine): MachineView {
    return { ...machine, ...publicPart(this.liveOf(machine.id)) };
  }
}

function publicPart({ status, version, problem, fix }: Live) {
  return { status, version, problem, fix };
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
