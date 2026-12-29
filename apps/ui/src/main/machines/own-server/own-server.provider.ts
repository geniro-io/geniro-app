import {
  type AddMachineInput,
  hostAndPort,
  type Machine,
  MACHINE_NAME_MAX,
  parseSshAddress,
} from '../../../shared/machines';
import { readAccepted } from '../machine-answers';
import { askStatus } from '../machine-connection';
import {
  MachineProvider,
  type MachineWork,
  type NewMachine,
} from '../machine-provider';
import {
  AddressNeededError,
  MachineError,
  type MachineWay,
  NoAnswerError,
} from '../machine-way';
import { type JoinLine, LINE_SCHEME, readJoinLine } from './join-line';
import type { Keyring } from './keyring';
import type { SshAccess } from './ssh-entry';
import {
  CONNECT_COMMAND,
  KeyRefusedError,
  OtherHostError,
  type SshDoor,
} from './ssh-way';

interface Address {
  host: string;
  port: number;
}

export interface OwnServerDeps {
  way: (door: SshDoor) => MachineWay;
  keyring: Keyring;
  /** Where this Mac has met the server that holds a key; `near` says whose settings of `ssh` to go by. */
  knownAddresses: (hostKey: string, near: string) => Promise<Address[]>;
  /** Where an address of the user's own leads, or null when `ssh` cannot say. */
  resolvedAddress: (address: string) => Promise<Address | null>;
  /** How this Mac is named in the server's list. */
  deviceLabel: string;
  now?: () => number;
}

/** Long enough for a server, short enough that the user is not kept waiting for one that went away. */
const REMOVE_TIMEOUT_MS = 15_000;

/**
 * A server of the user's own, reached over the SSH it already has. The line
 * `geniro connect` prints there brings a key that lets one Mac in once; over it
 * this Mac hands in a key of its own, which opens nothing but Geniro's port and
 * a shell of that user. An address instead of a line goes by the user's keys.
 */
export class OwnServerProvider extends MachineProvider<AddMachineInput> {
  readonly kind = 'own-server';

  constructor(private readonly deps: OwnServerDeps) {
    super();
  }

  async add(input: AddMachineInput, work: MachineWork): Promise<NewMachine> {
    const line = readJoinLine(input.line);
    if (line !== null) {
      return this.join(line, input.address, work);
    }
    if (input.line.includes(LINE_SCHEME)) {
      throw new MachineError(
        'A part of the line is missing. Copy it whole, from geniro:// to its end.',
      );
    }
    const address = input.line.trim();
    if (parseSshAddress(address) === null) {
      throw new MachineError(
        'This is neither a line from geniro connect nor an SSH address such as you@server.',
      );
    }
    return this.meet({ address, access: { by: 'user-ssh' } }, work);
  }

  wayTo({ address, access }: Pick<Machine, 'address' | 'access'>): MachineWay {
    return this.deps.way({ address, access });
  }

  async remove(
    machine: Pick<Machine, 'address' | 'access'>,
    { signal, through }: MachineWork & { through?: MachineWay },
  ): Promise<void> {
    const { access } = machine;
    if (access.by !== 'geniro-key') {
      return;
    }
    await (through ?? this.wayTo(machine))
      .run(`geniro devices remove ${access.keyId}`, {
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(REMOVE_TIMEOUT_MS),
        ]),
      })
      .catch(() => undefined);
    await this.deps.keyring.delete(access.keyId);
  }

  private async join(
    line: JoinLine,
    asked: string | null,
    work: MachineWork,
  ): Promise<NewMachine> {
    const key = await this.deps.keyring.create(work.signal);
    const access = {
      by: 'geniro-key',
      keyId: key.id,
      hostKey: line.hostKey,
    } as const;
    let address: string;
    try {
      address = await this.handIn(key.publicKey, line, asked, work);
    } catch (error) {
      await this.deps.keyring.delete(key.id).catch(() => undefined);
      throw error;
    }
    try {
      return await this.meet({ address, access }, work);
    } catch (error) {
      await this.remove({ address, access }, work).catch(() => undefined);
      throw error;
    }
  }

  /** Brings this Mac's key to the server of the line, wherever it is found. Answers the address that led there. */
  private async handIn(
    publicKey: string,
    line: JoinLine,
    asked: string | null,
    { signal }: MachineWork,
  ): Promise<string> {
    const access: SshAccess = {
      by: 'line',
      secret: line.secret,
      hostKey: line.hostKey,
    };
    let elsewhere: MachineError | null = null;
    for (const { host, port } of await this.addressesOf(line, asked)) {
      const address = `${line.user}@${hostAndPort(host, port)}`;
      try {
        readAccepted(
          await this.deps.way({ address, access }).run('geniro accept', {
            signal,
            input: `${JSON.stringify({ publicKey, label: this.deps.deviceLabel })}\n`,
          }),
        );
        return address;
      } catch (error) {
        signal.throwIfAborted();
        if (error instanceof KeyRefusedError) {
          throw this.spent(line);
        }
        if (error instanceof OtherHostError) {
          elsewhere = error;
        } else if (!(error instanceof NoAnswerError)) {
          throw error;
        }
      }
    }
    throw new AddressNeededError(
      elsewhere === null
        ? `This Mac cannot reach the server at ${hostAndPort(line.host, line.port)}. How do you reach it?`
        : `Another computer answers at ${hostAndPort(line.host, line.port)}, so nothing was sent. How do you reach your server?`,
    );
  }

  private async addressesOf(
    line: JoinLine,
    asked: string | null,
  ): Promise<Address[]> {
    if (asked !== null) {
      const resolved =
        parseSshAddress(asked) === null
          ? null
          : await this.deps.resolvedAddress(asked);
      if (resolved === null) {
        throw new AddressNeededError(
          'This is not an SSH address. Write what you type after ssh, such as you@server.',
        );
      }
      return [resolved];
    }
    const { host, port, hostKey, user } = line;
    const near = `${user}@${hostAndPort(host, port)}`;
    const known = await this.deps.knownAddresses(hostKey, near);
    return [
      ...known,
      ...(known.some((met) => met.host === host && met.port === port)
        ? []
        : [{ host, port }]),
    ];
  }

  private spent({ expiresAt }: JoinLine): MachineError {
    const now = (this.deps.now ?? Date.now)();
    return new MachineError(
      now >= expiresAt.getTime()
        ? 'This line has expired: it works for 15 minutes. Make a new one on the server:'
        : 'This line was used already. If that was not you, geniro devices there says who came in. A new line:',
      CONNECT_COMMAND,
    );
  }

  private async meet(
    door: Pick<Machine, 'address' | 'access'>,
    { signal }: MachineWork,
  ): Promise<NewMachine> {
    const { identity, problem, hostName } = await askStatus(
      this.wayTo(door),
      signal,
    );
    signal.throwIfAborted();
    if (identity === null) {
      throw new MachineError(
        problem ?? 'Geniro is starting there. Try again in a moment.',
      );
    }
    return {
      kind: this.kind,
      name: nameOf(hostName, door.address),
      ...door,
      geniroId: identity.geniroId,
    };
  }
}

/** The server's own word for itself, as one short line; its address when it has none. */
function nameOf(hostName: string, address: string): string {
  const clean = (text: string): string =>
    text
      .replace(/[^\p{L}\p{N} ._-]/gu, '')
      .trim()
      .slice(0, MACHINE_NAME_MAX);
  return (
    clean(hostName.replace(/\.local$/, '')) ||
    clean(address.replace(/^.*@/, '')) ||
    'Server'
  );
}
