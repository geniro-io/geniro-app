import { generateKeyPairSync } from 'node:crypto';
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

export interface KnownMac extends AllowedMac {
  lastSeenAt: string | null;
}

export interface JoiningDeps {
  keys: AuthorizedKeys;
  /** This machine's own SSH server, tried as a Mac would. */
  sshd: {
    hostKeyAt: (door: Door) => Promise<string>;
    way: (door: SshDoor) => MachineWay;
  };
  /** The gateway's port: the one a Mac may open a way to. */
  port: number;
  /** The command a one-time key runs, whatever its holder asks for. */
  acceptCommand: string;
  /** Throws while Geniro here cannot say who it is. */
  requireReady: () => void;
  signOut: (accessId: string) => void;
  lastSeen: (accessId: string) => string | null;
}

/** Lets a Mac of the user's in: a line that works once, the key handed in by it, and the list of those let in. */
export class Joining {
  private open: { expiresAt: number; timer: NodeJS.Timeout } | null = null;

  constructor(private readonly deps: JoiningDeps) {}

  /** A line of an earlier run of the service opens nothing any more. */
  start(): void {
    this.deps.keys.closeOnce();
  }

  stop(): void {
    this.close();
  }

  /**
   * Makes a line, tries both ways in it opens, and only then gives it out: the
   * one-time key, and a key as a Mac's with its tunnel to Geniro.
   */
  async connect(sshConnection: string, named: string): Promise<IssuedLine> {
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
    await this.allowOnce(once, { address, hostKey });
    try {
      await this.tryMacWay(address, hostKey);
    } catch (error) {
      this.close();
      throw error;
    }
    const expiresAt = Date.now() + LINE_MS;
    this.open = {
      expiresAt,
      timer: setTimeout(() => this.close(), LINE_MS).unref(),
    };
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

  /** What the one-time key's command was given. The first Mac to hand a key in is let in, and the line is spent. */
  accept(handedIn: string): { accepted: true } {
    const given = handedInSchema.parse(JSON.parse(handedIn));
    if ('check' in given) {
      return { accepted: true };
    }
    const { open } = this;
    const good = open !== null && Date.now() < open.expiresAt;
    this.close();
    if (!good) {
      throw new Error('This line was used already or has expired.');
    }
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
    return this.deps.keys
      .macs()
      .map((mac) => ({ ...mac, lastSeenAt: this.deps.lastSeen(mac.keyId) }));
  }

  /** Both what lets it in and what it is signed in with. False when there was no such key. */
  remove(keyId: string): boolean {
    this.deps.signOut(keyId);
    return this.deps.keys.removeMac(keyId);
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
    { address, hostKey }: { address: string; hostKey: string },
  ): Promise<void> {
    const until = new Date(Date.now() + LINE_MS);
    const written = [
      `${stampOf(until.toISOString())}Z`,
      stampOf(localIso(until)),
    ];
    let refusal: unknown = null;
    for (const time of written) {
      this.deps.keys.allowOnce(publicKey, {
        command: this.deps.acceptCommand,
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
    this.close();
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
