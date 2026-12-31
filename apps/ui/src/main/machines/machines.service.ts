import { randomUUID } from 'node:crypto';
import { Socket } from 'node:net';

import { IPC } from '../../shared/contracts';
import {
  type AddMachineInput,
  type AddMachineResult,
  type FolderMethod,
  type Machine,
  MACHINE_LOCATION_PREFIX,
  type MachineLink,
  type MachineView,
  MAX_MACHINES,
  MAX_UNENDED_SIGN_INS,
  type RemovedMachine,
  type UnendedSignIn,
} from '../../shared/machines';
import { shellQuote } from '../../shared/shell-quote';
import { callBridge, MachineSilentError } from './machine-bridge';
import {
  type ConnectionHost,
  failureOf,
  MachineConnection,
} from './machine-connection';
import type { NewMachine } from './machine-provider';
import type { MachineProviders } from './machine-providers';
import {
  AddressNeededError,
  type MachineWay,
  type TerminalProgram,
} from './machine-way';

const TICK_MS = 5_000;

const CLOSING = 'Geniro is closing.';
const REMOVED = 'This machine is not in the list any more.';
const RENEWED = 'This machine is reached in a new way.';

export interface MachinesDeps extends ConnectionHost {
  machines: () => Machine[];
  save: (machines: Machine[]) => void;
  /** The sign-ins whose end at the vendor was not confirmed, as they are stored. */
  unended: () => UnendedSignIn[];
  saveUnended: (records: UnendedSignIn[]) => void;
  providers: MachineProviders;
  /** What the daemon says of each machine now; null when it does not answer. */
  places: () => Promise<readonly { location: string; state: string }[] | null>;
  /** Has the daemon bring what chats there wrote, while the machine still lets this Mac in. */
  lastLook: (machineId: string) => Promise<void>;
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
  /** Aborted for a machine the user takes off the list. */
  private readonly leaving = new Map<string, AbortController>();

  constructor(private readonly deps: MachinesDeps) {}

  start(): void {
    this.timer = setInterval(() => this.tick(), TICK_MS);
    this.timer.unref();
    this.deps.providers['own-server'].resume(this.deps.machines());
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
  call(
    id: string,
    method: FolderMethod,
    args: readonly unknown[],
    guest: boolean,
  ): Promise<unknown> {
    return this.ask(id, IPC[method], args, { guest });
  }

  /** A channel of the machine's own process; rejects with its words after its name. */
  async ask(
    id: string,
    channel: string,
    args: readonly unknown[],
    options: { guest: boolean; timeoutMs?: number },
  ): Promise<unknown> {
    const machine = this.links().find((known) => known.id === id);
    if (machine === undefined) {
      throw new Error(REMOVED);
    }
    const { name, port, session } = machine;
    if (port === null || session === null) {
      throw new MachineSilentError(`${name} does not answer.`);
    }
    return callBridge({ port, session }, channel, args, options).catch(
      (error: unknown) => {
        const { message } = failureOf(error);
        throw error instanceof MachineSilentError
          ? new MachineSilentError(`${name}: ${message}`, { cause: error })
          : new Error(`${name}: ${message}`, { cause: error });
      },
    );
  }

  /**
   * Ends with a machine that was reached the whole way, sign-in included; one
   * that was not leaves nothing in the list and no access behind.
   * Adds the machine, or, for one that is in the list, takes the new access in
   * place of the old: its name, its chats and its window stay.
   */
  async add(input: AddMachineInput): Promise<AddMachineResult> {
    const { signal } = this.closing;
    const refuse = (error: unknown) => {
      const { message, fix } = failureOf(error);
      const needsAddress = error instanceof AddressNeededError;
      return { ok: false, problem: message, fix, needsAddress } as const;
    };
    const provider = this.deps.providers['own-server'];
    let found: NewMachine;
    try {
      found = await provider.add(input, { signal });
    } catch (error) {
      signal.throwIfAborted();
      return refuse(error);
    }
    const machines = this.deps.machines();
    const same = machines.find(({ geniroId }) => geniroId === found.geniroId);
    if (same !== undefined && found.access.by === 'user-ssh') {
      return refuse(
        new Error(`This machine is already in the list as ${same.name}.`),
      );
    }
    const machine: Machine = { id: same?.id ?? randomUUID(), ...found };
    let session: string;
    try {
      if (same === undefined && machines.length >= MAX_MACHINES) {
        throw new Error(`The list holds ${MAX_MACHINES} machines at most.`);
      }
      session = await this.prove(machine);
    } catch (error) {
      await provider
        .remove(machine, { signal })
        .catch((failure: unknown) => this.logOf(machine, failure));
      signal.throwIfAborted();
      return refuse(error);
    }
    // Read anew: it may have been renamed or removed while the way was proved.
    const standing = this.deps.machines();
    const before = standing.find(({ geniroId }) => geniroId === found.geniroId);
    if (before !== undefined) {
      return { ok: true, machine: await this.renew(before, found, session) };
    }
    this.deps.save([...standing, machine]);
    provider.kept(machine);
    this.deps.linked();
    this.connectionTo(machine).start(session);
    return { ok: true, machine: this.view(machine) };
  }

  /** Goes the whole way to the machine beside whatever stands now, before anything is saved or given up for it. */
  private async prove(machine: Machine): Promise<string> {
    const trial = this.connectionOf(machine);
    const end = (): void => void trial.end(CLOSING);
    this.closing.signal.addEventListener('abort', end, { once: true });
    try {
      return await trial.prove();
    } finally {
      this.closing.signal.removeEventListener('abort', end);
    }
  }

  private async renew(
    before: Machine,
    { address, access }: NewMachine,
    session: string,
  ): Promise<MachineView> {
    const machine: Machine = { ...before, address, access };
    this.deps.save(
      this.deps
        .machines()
        .map((known) => (known.id === machine.id ? machine : known)),
    );
    this.deps.providers[machine.kind].kept(machine);
    await this.drop(machine.id, RENEWED);
    // The machine ends the session together with the way in it was given over.
    await this.deps.session.signOut(machine.id);
    this.connectionTo(machine).start(session);
    this.letGo(before, this.deps.providers[machine.kind].wayTo(machine));
    return this.view(machine);
  }

  /** Behind the user's back: a machine that is off would keep them waiting for an answer nobody needs. */
  private letGo(machine: Machine, through: MachineWay): void {
    void this.deps.providers[machine.kind]
      .remove(machine, { signal: this.closing.signal, through })
      .then(({ command, keyKept }) => {
        if (command !== null || keyKept) {
          this.logOf(machine, new Error('its old key was not taken back'));
        }
      })
      .catch((error: unknown) => this.logOf(machine, error));
  }

  rename(id: string, name: string): MachineView {
    const machines = this.deps.machines();
    const machine = machines.find((known) => known.id === id);
    if (machine === undefined) {
      throw new Error(REMOVED);
    }
    const renamed = { ...machine, name };
    this.deps.save(
      machines.map((known) => (known.id === id ? renamed : known)),
    );
    this.deps.linked();
    this.deps.changed();
    return this.view(renamed);
  }

  async remove(id: string): Promise<RemovedMachine> {
    const listed = () => this.deps.machines().find((known) => known.id === id);
    if (listed() !== undefined) {
      await this.deps.lastLook(id);
    }
    // It may have been given a new way in meanwhile, and that is the one to take back.
    const machine = listed();
    const leaving = this.leavingOf(id);
    leaving.abort(new Error(REMOVED));
    const ended = this.drop(id, REMOVED);
    this.deps.save(this.deps.machines().filter((known) => known.id !== id));
    this.deps.linked();
    // A session it was about to store must be forgotten too.
    await ended;
    // Its page's data staying here must not leave this Mac let in there.
    await this.deps.session.forget(id).catch((error: unknown) => {
      if (machine !== undefined) {
        this.logOf(machine, error);
      }
    });
    this.leaving.delete(id);
    this.deps.changed();
    // The server takes this Mac's access, and erases the sign-ins only with no Mac left.
    const left =
      machine === undefined
        ? null
        : await this.deps.providers[machine.kind].remove(machine, {
            signal: this.closing.signal,
          });
    const signIns = left?.signIns ?? null;
    if (machine !== undefined && signIns !== null) {
      this.noteUnended(machine.name, signIns.unconfirmed);
    }
    return {
      accessCommand: left?.command ?? null,
      keyKept:
        left?.keyKept === true && machine?.access.by === 'geniro-key'
          ? machine.access.keyId
          : null,
      signInsLeft: machine !== undefined && signIns === null,
      signInsStay: signIns?.othersRemain ?? false,
      signInsProblem: signIns?.problem ?? null,
      notErased: signIns?.left ?? [],
      unreturned: signIns?.unreturned ?? [],
    };
  }

  /** A terminal of the machine in that folder, or its home: a shell, or the program named. */
  terminal(
    id: string,
    { cwd, command = [] }: { cwd: string | null; command?: readonly string[] },
  ): Promise<TerminalProgram> {
    const machine = this.deps.machines().find((known) => known.id === id);
    if (machine === undefined) {
      return Promise.reject(new Error(REMOVED));
    }
    const program =
      command.length === 0 ? '"$SHELL" -l' : command.map(shellQuote).join(' ');
    return this.deps.providers[machine.kind]
      .wayTo(machine)
      .terminal(
        `${cwd === null ? '' : `cd ${shellQuote(cwd)} && `}exec ${program}`,
        AbortSignal.any([this.closing.signal, this.leavingOf(id).signal]),
      );
  }

  /** A connection to a port of the machine's own `localhost`; one that cannot be made ends with the reason. */
  dial(id: string, port: number): Socket {
    const machine = this.deps.machines().find((known) => known.id === id);
    const socket =
      machine === undefined ? null : this.connectionTo(machine).dial(port);
    return (
      socket ??
      new Socket().destroy(
        new MachineSilentError(
          machine === undefined ? REMOVED : `${machine.name} does not answer.`,
        ),
      )
    );
  }

  dismissUnended(id: string): void {
    this.deps.saveUnended(
      this.deps.unended().filter((record) => record.id !== id),
    );
  }

  /** Kept after the machine leaves the list: the vendor still has its sign-in. */
  private noteUnended(machine: string, signIns: readonly string[]): void {
    if (signIns.length === 0) {
      return;
    }
    const at = new Date((this.deps.now ?? Date.now)()).toISOString();
    const others = this.deps
      .unended()
      .filter(
        (record) =>
          record.machine !== machine || !signIns.includes(record.signIn),
      );
    this.deps.saveUnended(
      [
        ...others,
        ...signIns.map((signIn) => ({
          id: randomUUID(),
          signIn,
          machine,
          at,
        })),
      ].slice(-MAX_UNENDED_SIGN_INS),
    );
  }

  /** Opens the machine's window, or throws the sentence that says why it cannot. */
  async open(id: string): Promise<void> {
    const machine = this.deps.machines().find((known) => known.id === id);
    if (machine === undefined) {
      throw new Error(REMOVED);
    }
    const leaving = this.leavingOf(id).signal;
    return this.connectionTo(machine).open((localPort, signal) =>
      this.deps.windows.open(
        machine,
        localPort,
        AbortSignal.any([signal, leaving]),
      ),
    );
  }

  private leavingOf(id: string): AbortController {
    const known = this.leaving.get(id) ?? new AbortController();
    this.leaving.set(id, known);
    return known;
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
    if (this.links().some(({ state }) => state === 'ready')) {
      void this.askShared();
    }
  }

  /** Only the daemon speaks the format of shared chats, so whether it can with each machine is its word. */
  private async askShared(): Promise<void> {
    for (const { location, state } of (await this.deps.places()) ?? []) {
      if (state === 'ready' || state === 'needs-update') {
        this.connections
          .get(location.slice(MACHINE_LOCATION_PREFIX.length))
          ?.shares(state === 'ready');
      }
    }
  }

  private connectionTo(machine: Machine): MachineConnection {
    const known = this.connections.get(machine.id);
    if (known !== undefined) {
      return known;
    }
    const connection = this.connectionOf(machine);
    this.connections.set(machine.id, connection);
    return connection;
  }

  private connectionOf(machine: Machine): MachineConnection {
    return new MachineConnection(machine, {
      ...this.deps,
      way: this.deps.providers[machine.kind].wayTo(machine),
      refused: () => this.deps.windows.close(machine.id),
    });
  }

  private logOf(machine: Machine, error: unknown): void {
    this.deps.log(`machine ${machine.id}: ${failureOf(error).message}`);
  }

  private view(machine: Machine): MachineView {
    return { ...machine, ...this.connectionTo(machine).view() };
  }
}
