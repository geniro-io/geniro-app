import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parseSshAddress, type SshTarget } from '../../shared/machines';
import { neutralEnv } from '../probe-env';
import { resolveBinary } from '../resolve-binary';

/** Long enough for a slow handshake, short enough that a dead address is told soon. */
const RUN_TIMEOUT_MS = 20_000;
const CONNECT_TIMEOUT_S = 10;
const TUNNEL_READY = 'geniro-tunnel-ready';
const MAX_OUTPUT_CHARS = 64_000;

/** Why the user's `ssh` could not do it: a sentence, and the command that fixes it when one does. */
export class SshError extends Error {
  constructor(
    message: string,
    readonly fix: string | null = null,
  ) {
    super(message);
  }
}

/** Silence, which the machine's state already says in full. */
export class NoAnswerError extends SshError {}

export interface Tunnel {
  /** Whether requests may still go through it. */
  isOpen: () => boolean;
  /** A new connection to the port the tunnel was opened to. */
  connect: () => Socket;
  close: () => void;
}

/** What the machines need of `ssh`; the user's own program and configuration, never a key of ours. */
export interface MachineSsh {
  run: (
    address: string,
    command: string,
    signal: AbortSignal,
  ) => Promise<string>;
  tunnel: (
    address: string,
    remotePort: number,
    onClosed: () => void,
    signal: AbortSignal,
  ) => Promise<Tunnel>;
}

export const userSsh: MachineSsh = { run, tunnel };

function targetOf(address: string): SshTarget {
  const target = parseSshAddress(address);
  if (target === null) {
    throw new SshError(
      'This is not an SSH address. Write it as you would after ssh, such as you@server.',
    );
  }
  return target;
}

/** The address as the user would type it after `ssh`. */
export function sshWords(address: string): string {
  const { destination, port } = targetOf(address);
  return port === null ? destination : `-p ${port} ${destination}`;
}

/**
 * What a connection of ours never carries, whatever the user's ssh config turns
 * on for the ones they open: their agent, their screen, their Kerberos ticket,
 * their forwarded ports. The address, the key and the route stay theirs.
 */
export const SSH_LIMITS = [
  // Nobody is here to answer: a question of ssh's own must be a failure.
  'BatchMode=yes',
  'ForwardAgent=no',
  'ForwardX11=no',
  'ForwardX11Trusted=no',
  'GSSAPIDelegateCredentials=no',
  'ClearAllForwardings=yes',
  'Tunnel=no',
  'PermitLocalCommand=no',
  'RemoteCommand=none',
  // A connection shared with the user's terminal would outlive ours, or end with theirs.
  'ControlPersist=no',
] as const;

function sshBinary(): string {
  const binary = resolveBinary('ssh');
  if (binary === null) {
    throw new SshError('This Mac has no ssh program.');
  }
  return binary;
}

function spawnSsh(
  address: string,
  options: readonly string[],
  command: string,
  signal: AbortSignal,
) {
  const { destination, port } = targetOf(address);
  const child = spawn(
    sshBinary(),
    [
      '-T',
      ...[
        ...SSH_LIMITS,
        `ConnectTimeout=${CONNECT_TIMEOUT_S}`,
        ...options,
      ].flatMap((option) => ['-o', option]),
      ...(port === null ? [] : ['-p', String(port)]),
      '--',
      destination,
      command,
    ],
    { env: neutralEnv(), stdio: ['pipe', 'pipe', 'pipe'], signal },
  );
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (text: string) => {
    stderr = `${stderr}${text}`.slice(-MAX_OUTPUT_CHARS);
  });
  child.stdin.on('error', () => undefined);
  return { child, said: () => stderr };
}

function run(
  address: string,
  command: string,
  signal: AbortSignal,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const { child, said } = spawnSsh(
      address,
      ['ControlMaster=no', 'ControlPath=none'],
      command,
      signal,
    );
    child.stdin.end();
    let stdout = '';
    let timedOut = false;
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      stdout = `${stdout}${text}`.slice(-MAX_OUTPUT_CHARS);
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, RUN_TIMEOUT_MS);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        resolve(stdout);
      } else {
        reject(
          timedOut
            ? new NoAnswerError(`Nothing answers at ${address}.`)
            : sshFailure(address, code, said()),
        );
      }
    });
  });
}

/**
 * Carries a socket of this Mac, in a folder only this user may enter, to
 * `remotePort` of the machine's loopback. The forwarding is asked of a running
 * connection of our own: named on its command line, it would go with the ones
 * `ClearAllForwardings` takes out of the user's config. The remote `cat` holds
 * the connection open and ends with our end of its input, so a tunnel never
 * outlives the app, however the app went.
 */
async function tunnel(
  address: string,
  remotePort: number,
  onClosed: () => void,
  signal: AbortSignal,
): Promise<Tunnel> {
  const folder = mkdtempSync(join(tmpdir(), 'geniro-'));
  const control = join(folder, 'c');
  const socket = join(folder, 's');
  const cleared = (): void => rmSync(folder, { recursive: true, force: true });
  try {
    const { child, ended } = await openConnection(address, control, signal);
    try {
      await forward(control, `${socket}:127.0.0.1:${remotePort}`, signal);
    } catch (error) {
      child.kill('SIGTERM');
      throw error;
    }
    let open = true;
    void ended.then(() => {
      open = false;
      cleared();
      onClosed();
    });
    return {
      isOpen: () => open,
      connect: () => connect(socket),
      close: () => {
        open = false;
        child.kill('SIGTERM');
      },
    };
  } catch (error) {
    cleared();
    throw error;
  }
}

function openConnection(address: string, control: string, signal: AbortSignal) {
  return new Promise<{
    child: ReturnType<typeof spawnSsh>['child'];
    ended: Promise<void>;
  }>((resolve, reject) => {
    const { child, said } = spawnSsh(
      address,
      [
        'ControlMaster=yes',
        `ControlPath=${control}`,
        'ServerAliveInterval=10',
        'ServerAliveCountMax=2',
      ],
      `echo ${TUNNEL_READY}; exec cat >/dev/null`,
      signal,
    );
    let stdout = '';
    let ready = false;
    const timer = setTimeout(() => child.kill('SIGKILL'), RUN_TIMEOUT_MS);
    const ended = new Promise<void>((settle) => {
      child.on('close', (code) => {
        clearTimeout(timer);
        settle();
        reject(sshFailure(address, code, said()));
      });
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      if (ready) {
        return;
      }
      stdout = `${stdout}${text}`.slice(-MAX_OUTPUT_CHARS);
      if (stdout.includes(TUNNEL_READY)) {
        ready = true;
        clearTimeout(timer);
        resolve({ child, ended });
      }
    });
  });
}

/** Asks our own running connection for one forwarding; reads no config and reaches no machine. */
function forward(
  control: string,
  forwarding: string,
  signal: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      sshBinary(),
      [
        '-F',
        '/dev/null',
        '-S',
        control,
        '-O',
        'forward',
        '-L',
        forwarding,
        '--',
        'geniro',
      ],
      { env: neutralEnv(), stdio: 'ignore', signal, timeout: RUN_TIMEOUT_MS },
    );
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new SshError('ssh could not open the way to Geniro there.'));
      }
    });
  });
}

/** `ssh` ends with 255 for a failure of its own, and with the remote command's code otherwise. */
export function sshFailure(
  address: string,
  code: number | null,
  stderr: string,
): SshError {
  const last = stderr.trim().split('\n').at(-1)?.trim() ?? '';
  if (code === 127) {
    return new SshError(
      'Geniro is not installed on this machine, or not for this user.',
    );
  }
  if (code !== 255 && code !== null) {
    return last.startsWith('Geniro is not running here')
      ? new SshError(
          'Geniro is not running on this machine.',
          `ssh -t ${sshWords(address)} sudo systemctl start geniro`,
        )
      : new SshError(last || `The machine answered with code ${code}.`);
  }
  if (/host key verification failed/i.test(stderr)) {
    return /identification has changed/i.test(stderr)
      ? new SshError(
          'This address answers with another key than before. Check that it is still your machine.',
        )
      : new SshError(
          'This Mac has not met this machine yet. Connect once in Terminal and confirm its key.',
          `ssh ${sshWords(address)}`,
        );
  }
  if (/permission denied/i.test(stderr)) {
    return new SshError(
      'The machine did not accept your SSH key. A connection that asks for a password does not work here.',
      `ssh-copy-id ${sshWords(address)}`,
    );
  }
  return new NoAnswerError(`Nothing answers at ${address}.`);
}
