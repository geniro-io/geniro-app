import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { MachineAccess } from '../../../shared/machines';
import type { HeldKey, Keyring } from './keyring';

/** The one-time key of a connection line, beside what a machine of the list is reached by. */
export type SshAccess =
  MachineAccess | { by: 'line'; secret: string; hostKey: string };

/** What one `ssh` of ours is started with, good until `leave`. */
export interface SshEntry {
  /** Ahead of everything else on its command line. */
  config: readonly string[];
  options: readonly string[];
  leave: () => void;
}

/** The name the server's key stands under in a list of known hosts that holds nothing else. */
const KNOWN_AS = 'geniro';
/** "ssh-ed25519" and the length of a key, as the SSH wire writes them; the key's 32 bytes follow. */
const ED25519_HEAD = Buffer.from(
  '0000000b7373682d6564323535313900000020',
  'hex',
);

/** `ssh-ed25519 AAAA…` of a key's 32 bytes in base64url. */
export function ed25519Line(rawKey: string): string {
  const blob = Buffer.concat([ED25519_HEAD, Buffer.from(rawKey, 'base64url')]);
  return `ssh-ed25519 ${blob.toString('base64')}`;
}

export async function enterWith(
  access: SshAccess,
  keyring: Keyring,
  signal: AbortSignal,
): Promise<SshEntry> {
  if (access.by === 'user-ssh') {
    return { config: [], options: [], leave: () => undefined };
  }
  const folder = mkdtempSync(join(tmpdir(), 'geniro-'));
  const known = join(folder, 'k');
  let held: HeldKey | null = null;
  const leave = (): void => {
    held?.end();
    rmSync(folder, { recursive: true, force: true });
  };
  try {
    writeFileSync(known, `${KNOWN_AS} ${ed25519Line(access.hostKey)}\n`);
    held = await keyring.hold(
      access.by === 'line' ? { once: access.secret } : { id: access.keyId },
      signal,
    );
    signal.throwIfAborted();
  } catch (error) {
    leave();
    throw error;
  }
  return {
    // Nothing of the user's own configuration speaks for a key of ours.
    config: ['-F', '/dev/null'],
    options: [
      'StrictHostKeyChecking=yes',
      `UserKnownHostsFile="${known}"`,
      'GlobalKnownHostsFile=/dev/null',
      `HostKeyAlias=${KNOWN_AS}`,
      'HostKeyAlgorithms=ssh-ed25519',
      'UpdateHostKeys=no',
      `IdentityAgent="${held.socket}"`,
      'IdentityFile=none',
      'PreferredAuthentications=publickey',
    ],
    leave,
  };
}
