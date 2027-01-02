import {
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

/** How a line of ours is told from the user's own: by the comment at its end. */
const ONCE_MARK = 'geniro-once';
const MAC_MARK = 'geniro-mac';
const MAC_LINE = new RegExp(
  ` (ssh-ed25519 \\S+) ${MAC_MARK}:([0-9a-f]{16}):([\\w-]*)$`,
);

/** Tells a command which key its connection came in by; whoever connected does not say it. */
export const MAC_KEY_ENV = 'GENIRO_MAC_KEY';

/** What was asked for, or a shell, as sshd itself would run it. In words of `sh`: the user's own shell may be any. */
const shellOf = (keyId: string): string =>
  `exec env ${MAC_KEY_ENV}=${keyId} sh -c 'if [ -n "$SSH_ORIGINAL_COMMAND" ]; then exec "$SHELL" -c "$SSH_ORIGINAL_COMMAND"; fi; exec "$SHELL" -l'`;

/** A Mac that is let in by a key of its own. */
export interface AllowedMac {
  keyId: string;
  label: string;
}

type MacKey = AllowedMac & { publicKey: string };

/**
 * The lines of `~/.ssh/authorized_keys` that are Geniro's. Every other line is
 * the user's and stays byte for byte; the file is replaced whole, so sshd
 * never reads half of one.
 */
export class AuthorizedKeys {
  constructor(private readonly path = authorizedKeysPath()) {}

  /** Lets the key run one command and nothing else, until `until`, in place of any such key before it. */
  allowOnce(
    publicKey: string,
    { command, until }: { command: string; until: string },
  ): void {
    this.write([
      ...this.lines().filter((line) => !isOnce(line)),
      `restrict,command="${command}",expiry-time="${until}" ${publicKey} ${ONCE_MARK}`,
    ]);
  }

  /** True when there was one: whoever closes it is the one it was for. */
  closeOnce(): boolean {
    return this.keep((line) => !isOnce(line));
  }

  /**
   * A key of a Mac: a shell of this user, in a terminal or not, and the ports of
   * this computer's own loopback, where Geniro and the sites its agents run
   * answer. It leads to no other computer, and opens no port here for others: sshd has no word for "no port" and
   * drops a key whose options it cannot read, so the one named is a port no
   * service has.
   */
  allowMac({ publicKey, keyId, label, port }: MacKey & { port: number }): void {
    this.write([
      ...this.lines().filter((line) => macOf(line)?.keyId !== keyId),
      macLine({ publicKey, keyId, label, port }),
    ]);
  }

  /** Every Mac let in gets the rights this version gives one, and the port Geniro has now. */
  renewMacs(port: number): void {
    const lines = this.lines();
    const renewed = lines.map((line) => {
      const mac = macOf(line);
      return mac === null ? line : macLine({ ...mac, port });
    });
    if (renewed.some((line, at) => line !== lines[at])) {
      this.write(renewed);
    }
  }

  macs(): AllowedMac[] {
    return this.lines().flatMap((line) => {
      const mac = macOf(line);
      return mac === null ? [] : [{ keyId: mac.keyId, label: mac.label }];
    });
  }

  removeMac(keyId: string): boolean {
    return this.keep((line) => macOf(line)?.keyId !== keyId);
  }

  private keep(stays: (line: string) => boolean): boolean {
    const lines = this.lines();
    const kept = lines.filter(stays);
    if (kept.length === lines.length) {
      return false;
    }
    this.write(kept);
    return true;
  }

  private lines(): string[] {
    try {
      const lines = readFileSync(this.path, 'utf8').split('\n');
      return lines.at(-1) === '' ? lines.slice(0, -1) : lines;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw error;
    }
  }

  private write(lines: readonly string[]): void {
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
    // The file may be a link into the user's dotfiles: the link stays one.
    const target = isLink(this.path) ? realpathSync(this.path) : this.path;
    const mode =
      (statSync(target, { throwIfNoEntry: false })?.mode ?? 0o600) & 0o777;
    const next = `${target}.geniro-${process.pid}`;
    try {
      writeFileSync(next, lines.map((line) => `${line}\n`).join(''), { mode });
      renameSync(next, target);
    } finally {
      rmSync(next, { force: true });
    }
  }
}

export function authorizedKeysPath(): string {
  return join(homedir(), '.ssh', 'authorized_keys');
}

function isLink(path: string): boolean {
  return lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() === true;
}

function isOnce(line: string): boolean {
  return line.endsWith(` ${ONCE_MARK}`);
}

function macOf(line: string): MacKey | null {
  const [, publicKey, keyId, label = ''] = MAC_LINE.exec(line) ?? [];
  return publicKey === undefined || keyId === undefined
    ? null
    : {
        publicKey,
        keyId,
        label: Buffer.from(label, 'base64url').toString('utf8'),
      };
}

function macLine({
  publicKey,
  keyId,
  label,
  port,
}: MacKey & { port: number }): string {
  const options = [
    'restrict',
    'pty',
    'port-forwarding',
    `permitopen="127.0.0.1:${port}"`,
    'permitopen="localhost:*"',
    'permitlisten="127.0.0.1:1"',
    `command="${shellOf(keyId).replaceAll('"', '\\"')}"`,
  ].join(',');
  const named = Buffer.from(label).toString('base64url');
  return `${options} ${publicKey} ${MAC_MARK}:${keyId}:${named}`;
}
