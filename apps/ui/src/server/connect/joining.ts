import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { userInfo } from 'node:os';

import { z } from 'zod';

import { machineIdentity } from '../../main/machines/machine-relay';
import type { MachineWay } from '../../main/machines/machine-way';
import {
  type JoinLine,
  writeJoinLine,
} from '../../main/machines/own-server/join-line';
import { ed25519Line } from '../../main/machines/own-server/ssh-entry';
import {
  KeyRefusedError,
  type SshDoor,
} from '../../main/machines/own-server/ssh-way';
import type { SignedInOwner } from '../../main/remote/remote-access';
import { hostAndPort, parseSshAddress } from '../../shared/machines';
import type { AllowedMac, AuthorizedKeys } from './authorized-keys';
import { addressOf, type Door, doorOf, whyRefused } from './front-door';
import { keyIdOf } from './key-id';

export const LINE_MINUTES = 15;
const LINE_MS = LINE_MINUTES * 60_000;
/** The names the way in is tried under, which no Mac has. */
const TRIED_AS = 'Geniro, trying the way in';

const handedInSchema = z.union([
  /** The server trying its own line: nothing is taken in. */
  z.strictObject({ check: z.literal(true) }),
  z.strictObject({
    publicKey: z.string().regex(/^ssh-ed25519 [A-Za-z0-9+/=]{68}$/),
    label: z
      .string()
      .max(300)
      .transform((label) =>
        label
          .replace(/\p{Cc}/gu, ' ')
          .trim()
          .slice(0, 120),
      )
      .transform((label) => label || 'A Mac'),
  }),
]);

export interface IssuedLine {
  line: string;
  expiresAt: string;
}

/** A Mac with a key of Geniro's, or one that comes by the user's own SSH and is signed in. */
export interface KnownMac extends AllowedMac {
  lastSeenAt: string | null;
}

/** By what a Mac asks to be signed in: the key sshd let it in by, or a name of its own when that key is none of Geniro's. */
export interface AskedAccess {
  key: string | null;
  named: string | null;
}

/** What became of the sign-ins the Macs gave this machine when one of them went. */
export interface SignInsLeft {
  /** Still here, and agents work by them: sign-ins, or the rest that Mac shared. */
  left: string[];
  /** Erased here, and the vendor did not say that they ended. */
  unconfirmed: string[];
  /** What chats here wrote and that Mac has not got: kept for the day it is let in again. */
  unreturned: string[];
  /** Another Mac is let in, so the sign-ins stay for it. */
  othersRemain: boolean;
  /** Why nothing is known of them. */
  problem: string | null;
}

export interface RemovedMac {
  /** False when it was let in no more already. */
  was: boolean;
  signIns: SignInsLeft;
}

const NOTHING: SignInsLeft = {
  left: [],
  unconfirmed: [],
  unreturned: [],
  othersRemain: false,
  problem: null,
};

export interface JoiningDeps {
  keys: AuthorizedKeys;
  /** This machine's own SSH server, tried as a Mac would. */
  sshd: {
    hostKeyAt: (door: Door) => Promise<string>;
    way: (door: SshDoor) => MachineWay;
  };
  /** The gateway's port: the one a Mac may open a way to. */
  port: number;
  /** The command the one-time key of a line runs, whatever its holder asks for. */
  acceptCommand: (lineId: string) => string;
  /** Throws while Geniro here cannot say who it is. */
  requireReady: () => void;
  signOut: (accessId: string) => void;
  /** No Mac is let in: what they signed this machine in with is erased. */
  nobodyLeft: () => Promise<Pick<SignInsLeft, 'left' | 'unconfirmed'>>;
  /** Erases what the Mac of that access shared with its chats here, or with null what any Mac did. */
  eraseShared: (
    accessId: string | null,
  ) => Promise<Pick<SignInsLeft, 'left' | 'unreturned'>>;
  signedIn: () => SignedInOwner[];
}

const SHARED = 'its memory, skills and MCP keys';

interface OpenLine {
  id: string;
  /** The one end of it: for sshd, for the line and for this service alike. */
  expiresAt: number;
  timer: NodeJS.Timeout;
}

/** Lets a Mac of the user's in: a line that works once, the key handed in by it, and the list of those let in. */
export class Joining {
  /** The one line that lets a Mac in now, known by its id to the command its key runs. */
  private open: OpenLine | null = null;
  private making = false;
  /** One removal after another: whether it erases is judged by who is left at its turn. */
  private removals: Promise<unknown> = Promise.resolve();

  constructor(private readonly deps: JoiningDeps) {}

  /** A line of an earlier run of the service opens nothing any more, and the keys let in have the rights of this one. */
  start(): void {
    this.deps.keys.closeOnce();
    this.deps.keys.renewMacs(this.deps.port);
  }

  stop(): void {
    this.close();
  }

  /**
   * Makes a line, tries both ways in it opens, and only then gives it out: the
   * one-time key, and a key as a Mac's with its tunnel to Geniro.
   */
  async connect(sshConnection: string, named: string): Promise<IssuedLine> {
    if (this.making) {
      throw new Error('Another line is being made now. Try again in a moment.');
    }
    this.making = true;
    try {
      return await this.issue(sshConnection, named);
    } finally {
      this.making = false;
    }
  }

  private async issue(
    sshConnection: string,
    named: string,
  ): Promise<IssuedLine> {
    this.deps.requireReady();
    const told = named === '' ? addressOf(sshConnection) : namedDoor(named);
    const door = doorOf(sshConnection);
    const at =
      sshConnection === '' && named !== ''
        ? { ...door, port: told.port }
        : door;
    const hostKey = await this.deps.sshd.hostKeyAt(at);
    this.close();
    const once = newKey();
    const user = userInfo().username;
    const address = `${user}@${hostAndPort(at.host, at.port)}`;
    // sshd reads whole seconds.
    const expiresAt = Math.floor((Date.now() + LINE_MS) / 1000) * 1000;
    const issued: OpenLine = {
      id: randomUUID(),
      expiresAt,
      timer: setTimeout(() => this.close(), expiresAt - Date.now()).unref(),
    };
    this.open = issued;
    try {
      await this.allowOnce(once, issued, { address, hostKey });
      await this.tryMacWay(address, hostKey);
    } catch (error) {
      this.close();
      throw error;
    }
    const line: JoinLine = {
      user,
      ...told,
      expiresAt: new Date(expiresAt),
      hostKey,
      secret: once.secret,
    };
    return {
      line: writeJoinLine(line),
      expiresAt: new Date(expiresAt).toISOString(),
    };
  }

  /**
   * What the one-time key's command was given. The first Mac to hand a key in
   * is let in, and the line is spent. A connection that came in by a line
   * before this one stays shut out, and does this one no harm.
   */
  accept(lineId: string, handedIn: string): { accepted: true } {
    const given = handedInSchema.parse(JSON.parse(handedIn));
    const { open } = this;
    if (open?.id !== lineId || Date.now() >= open.expiresAt) {
      throw new Error('This line is not valid any more.');
    }
    if ('check' in given) {
      return { accepted: true };
    }
    this.close();
    const { publicKey, label } = given;
    this.deps.keys.allowMac({
      publicKey,
      label,
      keyId: keyIdOf(publicKey),
      port: this.deps.port,
    });
    return { accepted: true };
  }

  macs(): KnownMac[] {
    const known = new Map<string, KnownMac>(
      this.deps.keys
        .macs()
        .map((mac) => [mac.keyId, { ...mac, lastSeenAt: null }]),
    );
    for (const { accessId, label, lastSeenAt } of this.deps.signedIn()) {
      known.set(accessId, {
        keyId: accessId,
        label: known.get(accessId)?.label ?? label,
        lastSeenAt,
      });
    }
    return [...known.values()];
  }

  /**
   * The access a session is tied to, so that taking that one back ends it. A
   * key that was taken back signs nobody in, though its connection is still open.
   */
  accessOf({ key, named }: AskedAccess): string {
    const keys = this.deps.keys.macs().map(({ keyId }) => keyId);
    if (key !== null) {
      if (!keys.includes(key)) {
        throw new Error('This Mac is let in here no more.');
      }
      return key;
    }
    const access = z.uuid().safeParse(named);
    if (!access.success) {
      throw new Error('This app is too old for the Geniro here. Update it.');
    }
    return access.data;
  }

  /**
   * Takes back what lets it in and what it is signed in with, and only with no
   * Mac left erases the sign-ins they gave. What it shared with its chats here
   * goes with it. Done again, it erases what the first
   * time could not, while still nobody is let in.
   */
  remove(keyId: string): Promise<RemovedMac> {
    const mine = this.removals.then(() => this.takeOut(keyId));
    this.removals = mine.catch(() => undefined);
    return mine;
  }

  private async takeOut(keyId: string): Promise<RemovedMac> {
    const was = this.macs().some((mac) => mac.keyId === keyId);
    this.deps.signOut(keyId);
    this.deps.keys.removeMac(keyId);
    const { left, unreturned } = await this.deps
      .eraseShared(this.macs().length > 0 ? keyId : null)
      .catch(() => ({ left: [SHARED], unreturned: [] }));
    const shared = { ...NOTHING, left, unreturned };
    // Asked anew: another Mac may have been let in while that went on.
    if (this.macs().length > 0) {
      return { was, signIns: { ...shared, othersRemain: true } };
    }
    const signIns = await this.deps.nobodyLeft().then(
      (gone) => ({ ...shared, ...gone, left: [...gone.left, ...left] }),
      (error: unknown) => ({
        ...shared,
        problem: error instanceof Error ? error.message : String(error),
      }),
    );
    return { was, signIns };
  }

  private close(): void {
    if (this.open !== null) {
      clearTimeout(this.open.timer);
      this.open = null;
    }
    this.deps.keys.closeOnce();
  }

  /** An sshd older than the `Z` of a time in UTC refuses the key for it, and takes one in its own time. */
  private async allowOnce(
    { publicKey, secret }: NewKey,
    { id, expiresAt }: OpenLine,
    { address, hostKey }: { address: string; hostKey: string },
  ): Promise<void> {
    const until = new Date(expiresAt);
    const written = [
      `${stampOf(until.toISOString())}Z`,
      stampOf(localIso(until)),
    ];
    let refusal: unknown = null;
    for (const time of written) {
      this.deps.keys.allowOnce(publicKey, {
        command: this.deps.acceptCommand(id),
        until: time,
      });
      try {
        await this.deps.sshd
          .way({
            address,
            access: { by: 'line', secret, hostKey },
          })
          .run('geniro accept', {
            signal: AbortSignal.timeout(20_000),
            input: '{"check":true}\n',
          });
        return;
      } catch (error) {
        refusal = error;
      }
    }
    throw refused('a key of Geniro', refusal);
  }

  private async tryMacWay(address: string, hostKey: string): Promise<void> {
    const { publicKey, secret } = newKey();
    const keyId = keyIdOf(publicKey);
    this.deps.keys.allowMac({
      publicKey,
      keyId,
      label: TRIED_AS,
      port: this.deps.port,
    });
    try {
      const signal = AbortSignal.timeout(20_000);
      const tunnel = await this.deps.sshd
        .way({
          address,
          access: { by: 'line', secret, hostKey },
        })
        .tunnel(this.deps.port, () => undefined, signal);
      try {
        await machineIdentity(tunnel);
      } finally {
        tunnel.close();
      }
    } catch (error) {
      throw refused('the way to Geniro', error);
    } finally {
      this.deps.keys.removeMac(keyId);
    }
  }
}

interface NewKey {
  publicKey: string;
  secret: string;
}

function newKey(): NewKey {
  const { x = '', d = '' } = generateKeyPairSync('ed25519').privateKey.export({
    format: 'jwk',
  });
  return { publicKey: ed25519Line(x), secret: d };
}

function namedDoor(named: string): Door {
  const target = parseSshAddress(named);
  if (target === null || target.destination.includes('@')) {
    throw new Error(
      `This is not an address: ${named}. Write host or host:port.`,
    );
  }
  return { host: target.destination, port: target.port ?? 22 };
}

function refused(what: string, error: unknown): Error {
  const said =
    error instanceof KeyRefusedError
      ? ''
      : ` It said: ${error instanceof Error ? error.message : String(error)}`;
  return new Error(
    [
      `The SSH server of this machine does not let ${what} through, so no line was made.${said}`,
      ...whyRefused().map((reason) => `  ${reason}`),
    ].join('\n'),
  );
}

/** `2026-12-29T10:20:30.400Z` as `20261229102030`. */
function stampOf(iso: string): string {
  return iso.replace(/\D/g, '').slice(0, 14);
}

function localIso(date: Date): string {
  return new Date(
    date.getTime() - date.getTimezoneOffset() * 60_000,
  ).toISOString();
}
