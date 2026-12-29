import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { MachineAccess } from '../../../shared/machines';
import { neutralEnv } from '../../probe-env';
import { resolveBinary } from '../../resolve-binary';
import { MachineError } from '../machine-way';
import type { Keyring, KeyToLoad } from './keyring';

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
const AGENT_READY = 'geniro-agent-ready';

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
  const socket = join(folder, 'a');
  const known = join(folder, 'k');
  let agent: { end: () => void } | null = null;
  const leave = (): void => {
    agent?.end();
    rmSync(folder, { recursive: true, force: true });
  };
  try {
    writeFileSync(known, `${KNOWN_AS} ${ed25519Line(access.hostKey)}\n`);
    agent = await startAgent(socket, signal);
    const key: KeyToLoad =
      access.by === 'line' ? { once: access.secret } : { id: access.keyId };
    await keyring.load(socket, key, signal);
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
      `IdentityAgent="${socket}"`,
      'IdentityFile=none',
      'PreferredAuthentications=publickey',
    ],
    leave,
  };
}

/** Waits for the agent's socket, says so, and ends the agent once its own input ends. */
const HOLD_AGENT = `"$1" -D -a "$2" >/dev/null 2>&1 & agent=$!
while [ ! -S "$2" ]; do kill -0 $agent 2>/dev/null || exit 1; sleep 0.05; done
echo ${AGENT_READY}; cat >/dev/null; kill $agent`;

/**
 * An ssh-agent of our own, for one connection to be made. It ends with our end
 * of its shell's input: no key stays in memory after the app, however the app
 * went.
 */
function startAgent(
  socket: string,
  signal: AbortSignal,
): Promise<{ end: () => void }> {
  const binary = resolveBinary('ssh-agent');
  if (binary === null) {
    throw new MachineError('There is no ssh-agent program here.');
  }
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const child = spawn('/bin/sh', ['-c', HOLD_AGENT, 'sh', binary, socket], {
      env: neutralEnv(),
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    const end = (): void => {
      signal.removeEventListener('abort', end);
      child.stdin.end();
    };
    signal.addEventListener('abort', end);
    child.stdin.on('error', () => undefined);
    child.on('error', reject);
    child.on('close', () => {
      signal.removeEventListener('abort', end);
      reject(new MachineError('ssh-agent could not be started.'));
    });
    let said = '';
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      said = `${said}${text}`.slice(-1_000);
      if (said.includes(AGENT_READY)) {
        resolve({ end });
      }
    });
  });
}
