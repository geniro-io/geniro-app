import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  type AddMachineInput,
  hostAndPort,
  type Machine,
  MACHINE_NAME_MAX,
  parseSshAddress,
} from '../../../shared/machines';
import {
  readAccepted,
  readRemoved,
  type ServerSignIns,
  UnreadableAnswerError,
} from '../machine-answers';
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
import type { UnfinishedJoin, UnfinishedJoins } from './unfinished-joins';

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
  unfinished: UnfinishedJoins;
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
const UNFINISHED_KEPT_MS = 15 * 60_000;
/** A server that answers no more by then holds a key nobody has: this Mac erases its own. */
const GIVEN_UP_AFTER_MS = 30 * 24 * 60 * 60_000;

/** Past the server's own wait for the vendors (`ERASE_TIMEOUT_MS`); one that went away fails to connect long before. */
const REMOVE_TIMEOUT_MS = 50_000;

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

  override kept({ access }: Pick<Machine, 'access'>): void {
    if (access.by === 'geniro-key') {
      this.deps.unfinished.drop(access.keyId);
    }
  }

  override resume(machines: readonly Machine[]): void {
    machines.forEach((machine) => this.kept(machine));
    this.deps.unfinished.all().forEach((join) => this.letGoLater(join));
  }

  async remove(
    { id, ...door }: Pick<Machine, 'id' | 'address' | 'access'>,
    work: MachineWork & { through?: MachineWay },
  ): Promise<AccessLeft> {
    const { access } = door;
    if (access.by !== 'geniro-key') {
      return { ...(await this.shutOut(id, door, work)), keyKept: false };
    }
    const mine = { address: door.address, access };
    return this.isUnfinished(access.keyId)
      ? { ...(await this.letGo(mine, work)), keyKept: false }
      : this.giveUp(mine, work);
  }

  /** Both ends of a key of Geniro's. */
  private async giveUp(
    door: KeyedDoor,
    work: MachineWork & { through?: MachineWay },
  ): Promise<AccessLeft> {
    const { keyId } = door.access;
    const ended = await this.shutOut(keyId, door, work);
    const keyKept = await this.deps.keyring.delete(keyId).then(
      () => false,
      () => true,
    );
    return { ...ended, keyKept };
  }

  /**
   * Ends the access of that name and the session tied to it, and hears what the
   * server did with the sign-ins: it alone knows who else is let in. Answers the
   * command that does it when the machine did not.
   */
  private async shutOut(
    accessId: string,
    door: Pick<Machine, 'address' | 'access'>,
    { signal, through }: MachineWork & { through?: MachineWay },
  ): Promise<Pick<AccessLeft, 'command' | 'signIns'>> {
    const command = `geniro devices remove ${accessId}`;
    return (through ?? this.wayTo(door))
      .run(`${command} --json`, {
        signal: AbortSignal.any([
          signal,
          AbortSignal.timeout(REMOVE_TIMEOUT_MS),
        ]),
        timeoutMs: REMOVE_TIMEOUT_MS,
      })
      .then(
        (said) => ({ command: null, signIns: signInsOf(said) }),
        (error: unknown) => ({
          // Shut out already: by the owner there, or by an earlier try.
          command:
            through === undefined &&
            door.access.by === 'geniro-key' &&
            error instanceof KeyRefusedError
              ? null
              : command,
          signIns: null,
        }),
      );
  }

  private async join(
    line: JoinLine,
    asked: string | null,
    work: MachineWork,
  ): Promise<NewMachine> {
    const attempt = this.deps.unfinished
      .all()
      .find((join) => join.line === nameOfLine(line));
    if (attempt !== undefined) {
      const entered = await this.enteredBy(doorOf(attempt), work);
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
    /** Written down before the server can have it, so that no end of this app loses track of the key. */
    const goingTo = (address: string): void => {
      const join = {
        line: nameOfLine(line),
        address,
        keyId: key.id,
        hostKey: line.hostKey,
        since: this.now(),
      };
      if (!this.isUnfinished(key.id)) {
        this.letGoLater(join);
      }
      this.deps.unfinished.put(join);
    };
    let address: string;
    try {
      address = await this.handIn(key.publicKey, line, asked, goingTo, work);
    } catch (error) {
      // Cut off by the end of the app, it is looked at when the app is back.
      work.signal.throwIfAborted();
      if (error instanceof UnheardError) {
        const entered = await this.enteredBy(
          { address: error.address, access },
          work,
        );
        if (entered !== null) {
          return entered;
        }
        throw new MachineError(
          'The connection to the server broke before it let this Mac in. Try again.',
        );
      }
      await this.forgetKey(key.id);
      throw error;
    }
    try {
      return await this.meet({ address, access }, work);
    } catch (error) {
      work.signal.throwIfAborted();
      await this.letGo({ address, access }, work);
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
    door: KeyedDoor,
    work: MachineWork,
  ): Promise<NewMachine | null> {
    for (let asked = 1; ; asked += 1) {
      try {
        return await this.meet(door, work);
      } catch (error) {
        work.signal.throwIfAborted();
        if (error instanceof KeyRefusedError) {
          await this.forgetKey(door.access.keyId);
          return null;
        }
        if (!(error instanceof NoAnswerError)) {
          await this.letGo(door, work);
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

  private isUnfinished(keyId: string): boolean {
    return this.deps.unfinished.all().some((join) => join.keyId === keyId);
  }

  /** Once its line can bring it in no more, a key that got no machine into the list goes. */
  private letGoLater({ keyId, since }: UnfinishedJoin): void {
    setTimeout(
      () => void this.letGoUnfinished(keyId),
      Math.max(0, since + UNFINISHED_KEPT_MS - this.now()),
    ).unref();
  }

  private async letGoUnfinished(keyId: string): Promise<void> {
    const join = this.deps.unfinished
      .all()
      .find((known) => known.keyId === keyId);
    if (join === undefined) {
      return;
    }
    const { command } = await this.letGo(doorOf(join), {
      signal: AbortSignal.timeout(60_000),
    });
    if (command !== null && this.now() - join.since > GIVEN_UP_AFTER_MS) {
      await this.forgetKey(keyId);
    }
  }

  /** The key stays while the server is silent: nothing else can shut itself out there. The next start tries again. */
  private async letGo(
    door: KeyedDoor,
    work: MachineWork,
  ): Promise<Pick<AccessLeft, 'command' | 'signIns'>> {
    const ended = await this.shutOut(door.access.keyId, door, work);
    if (ended.command === null) {
      await this.forgetKey(door.access.keyId);
    }
    return ended;
  }

  private async forgetKey(keyId: string): Promise<void> {
    await this.deps.keyring.delete(keyId).then(
      () => this.deps.unfinished.drop(keyId),
      () => undefined,
    );
  }

  private now(): number {
    return (this.deps.now ?? Date.now)();
  }

  /** Brings this Mac's key to the server of the line, wherever it is found. Answers the address that led there. */
  private async handIn(
    publicKey: string,
    line: JoinLine,
    asked: string | null,
    goingTo: (address: string) => void,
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
      goingTo(address);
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
    return new MachineError(
      this.now() >= expiresAt.getTime()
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

/** Null for an answer of no words this app reads. */
function signInsOf(said: string): ServerSignIns | null {
  try {
    return readRemoved(said).signIns;
  } catch {
    return null;
  }
}

function nameOfLine({ secret }: JoinLine): string {
  return createHash('sha256').update(secret).digest('hex');
}

function doorOf({ address, keyId, hostKey }: UnfinishedJoin): KeyedDoor {
  return { address, access: { by: 'geniro-key', keyId, hostKey } };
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
