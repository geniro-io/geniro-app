import { setTimeout as sleep } from 'node:timers/promises';

import {
  type AddMachineInput,
  hostAndPort,
  type Machine,
  MACHINE_NAME_MAX,
  parseSshAddress,
} from '../../../shared/machines';
import { readAccepted, UnreadableAnswerError } from '../machine-answers';
import { askStatus } from '../machine-connection';
import {
  type AccessLeft,
  MachineProvider,
  type MachineWork,
  type NewMachine,
} from '../machine-provider';
import {
  AddressNeededError,
  AnswerLostError,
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
  pause?: (ms: number) => Promise<void>;
}

type KeyedDoor = {
  address: string;
  access: Extract<Machine['access'], { by: 'geniro-key' }>;
};

/** The key was handed in at `address`, and what the server made of it was not heard. */
class UnheardError extends Error {
  constructor(readonly address: string) {
    super('the answer was lost');
  }
}

/** How often a key whose answer was lost is tried before the user is told. */
const ASKS_AFTER_LOSS = 3;
const ASK_AGAIN_MS = 3_000;
/** As long as a line can be pasted again. */
const UNHEARD_KEPT_MS = 15 * 60_000;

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
  /** Keys handed in by a line whose answer never came, by the line's secret. In memory only. */
  private readonly unheard = new Map<string, KeyedDoor>();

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
    { id, ...door }: Pick<Machine, 'id' | 'address' | 'access'>,
    work: MachineWork & { through?: MachineWay },
  ): Promise<AccessLeft> {
    const { access } = door;
    if (access.by !== 'geniro-key') {
      return { command: await this.shutOut(id, door, work), keyKept: false };
    }
    return this.giveUp({ address: door.address, access }, work);
  }

  /** Both ends of a key of Geniro's. */
  private async giveUp(
    door: KeyedDoor,
    work: MachineWork & { through?: MachineWay },
  ): Promise<AccessLeft> {
    const { keyId } = door.access;
    const command = await this.shutOut(keyId, door, work);
    const keyKept = await this.deps.keyring.delete(keyId).then(
      () => false,
      () => true,
    );
    return { command, keyKept };
  }

  /** Ends the access of that name and the session tied to it. Answers the command that does it when the machine did not. */
  private async shutOut(
    accessId: string,
    door: Pick<Machine, 'address' | 'access'>,
    { signal, through }: MachineWork & { through?: MachineWay },
  ): Promise<string | null> {
    const command = `geniro devices remove ${accessId}`;
    const ended = await (through ?? this.wayTo(door))
      .run(command, {
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(REMOVE_TIMEOUT_MS),
        ]),
      })
      .then(
        () => true,
        // Shut out already: by the owner there, or by an earlier try.
        (error: unknown) =>
          through === undefined &&
          door.access.by === 'geniro-key' &&
          error instanceof KeyRefusedError,
      );
    return ended ? null : command;
  }

  private async join(
    line: JoinLine,
    asked: string | null,
    work: MachineWork,
  ): Promise<NewMachine> {
    const attempt = this.unheard.get(line.secret);
    if (attempt !== undefined) {
      const entered = await this.enteredBy(line, attempt, work);
      if (entered !== null) {
        return entered;
      }
    }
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
      if (error instanceof UnheardError) {
        const lost = { address: error.address, access };
        this.keepUnheard(line, lost);
        const entered = await this.enteredBy(line, lost, work);
        if (entered !== null) {
          return entered;
        }
        throw new MachineError(
          'The connection to the server broke before it let this Mac in. Try again.',
        );
      }
      await this.deps.keyring.delete(key.id).catch(() => undefined);
      throw error;
    }
    try {
      return await this.meet({ address, access }, work);
    } catch (error) {
      await this.giveUp({ address, access }, work).catch(() => undefined);
      throw error;
    }
  }

  /**
   * The server spent the line, or it did not: only it knows, since its answer
   * was lost. The key it may have taken answers that. Null when it took none;
   * the key is gone then. Silence is neither: the key stays, for the same line
   * pasted again.
   */
  private async enteredBy(
    line: JoinLine,
    door: KeyedDoor,
    work: MachineWork,
  ): Promise<NewMachine | null> {
    for (let asked = 1; ; asked += 1) {
      try {
        const met = await this.meet(door, work);
        this.unheard.delete(line.secret);
        return met;
      } catch (error) {
        work.signal.throwIfAborted();
        if (error instanceof KeyRefusedError) {
          this.unheard.delete(line.secret);
          await this.deps.keyring
            .delete(door.access.keyId)
            .catch(() => undefined);
          return null;
        }
        if (!(error instanceof NoAnswerError)) {
          this.unheard.delete(line.secret);
          await this.giveUp(door, work).catch(() => undefined);
          throw error;
        }
        if (asked === ASKS_AFTER_LOSS) {
          throw new MachineError(
            'The connection broke before the server said whether it let this Mac in. Paste the same line again once it answers.',
          );
        }
        await (this.deps.pause ?? sleep)(ASK_AGAIN_MS);
      }
    }
  }

  private keepUnheard(line: JoinLine, door: KeyedDoor): void {
    this.unheard.set(line.secret, door);
    setTimeout(() => {
      if (this.unheard.delete(line.secret)) {
        void this.giveUp(door, { signal: AbortSignal.timeout(60_000) }).catch(
          () => undefined,
        );
      }
    }, UNHEARD_KEPT_MS).unref();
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
        if (
          error instanceof AnswerLostError ||
          error instanceof UnreadableAnswerError
        ) {
          throw new UnheardError(address);
        }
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
        ? 'This line has expired: it works for 15 minutes. Make a new one.'
        : 'This line is not valid any more. Make a new one.',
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
