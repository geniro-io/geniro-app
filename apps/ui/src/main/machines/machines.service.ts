import { randomUUID } from 'node:crypto';

import { IPC } from '../../shared/contracts';
import {
  type AddMachineInput,
  type AddMachineResult,
  type FolderMethod,
  type Machine,
  type MachineLink,
  type MachineView,
  MAX_MACHINES,
  parseSshAddress,
} from '../../shared/machines';
import type { MachineStatusAnswer } from './machine-answers';
import { callBridge } from './machine-bridge';
import {
  askStatus,
  type ConnectionHost,
  failureOf,
  MachineConnection,
} from './machine-connection';
import type { MachineWay } from './machine-way';

const TICK_MS = 5_000;

const CLOSING = 'Geniro is closing.';
const REMOVED = 'This machine is not in the list any more.';

export interface MachinesDeps extends ConnectionHost {
  machines: () => Machine[];
  save: (machines: Machine[]) => void;
  way: (address: string) => MachineWay;
  windows: {
    open: (
      machine: Machine,
      localPort: number,
      signal: AbortSignal,
    ) => Promise<void>;
    close: (machineId: string) => void;
  };
}

/** The machines of the user's own: their list, whether each answers, and their windows. */
export class MachinesService {
  private readonly connections = new Map<string, MachineConnection>();
  private timer: NodeJS.Timeout | null = null;
  private readonly closing = new AbortController();

  constructor(private readonly deps: MachinesDeps) {}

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
    for (const id of [...this.connections.keys()]) {
      void this.drop(id, CLOSING);
    }
  }

  /** The Mac woke up or changed networks: ask every machine at once. */
  checkNow(): void {
    for (const connection of this.connections.values()) {
      connection.hurry();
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
    return this.deps.machines().map((machine) => {
      const { id, name, geniroId } = machine;
      return { id, name, geniroId, ...this.connectionTo(machine).link() };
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
      service = await askStatus(this.deps.way(input.address), signal);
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
    this.connectionTo(machine).start();
    return { ok: true, machine: this.view(machine) };
  }

  async remove(id: string): Promise<void> {
    const ended = this.drop(id, REMOVED);
    this.deps.save(this.deps.machines().filter((machine) => machine.id !== id));
    this.deps.linked();
    // A session it was about to store must be forgotten too.
    await ended;
    await this.deps.session.forget(id);
    this.deps.changed();
  }

  /** Opens the machine's window, or throws the sentence that says why it cannot. */
  async open(id: string): Promise<void> {
    const machine = this.deps.machines().find((known) => known.id === id);
    if (machine === undefined) {
      throw new Error(REMOVED);
    }
    return this.connectionTo(machine).open((localPort, signal) =>
      this.deps.windows.open(machine, localPort, signal),
    );
  }

  private async drop(id: string, reason: string): Promise<void> {
    this.deps.windows.close(id);
    const connection = this.connections.get(id);
    this.connections.delete(id);
    await connection?.end(reason);
  }

  private tick(): void {
    for (const machine of this.deps.machines()) {
      this.connectionTo(machine).tick();
    }
  }

  private connectionTo(machine: Machine): MachineConnection {
    const known = this.connections.get(machine.id);
    if (known !== undefined) {
      return known;
    }
    const connection = new MachineConnection(machine, {
      ...this.deps,
      way: this.deps.way(machine.address),
      refused: () => this.deps.windows.close(machine.id),
    });
    this.connections.set(machine.id, connection);
    return connection;
  }

  private view(machine: Machine): MachineView {
    return { ...machine, ...this.connectionTo(machine).view() };
  }
}
