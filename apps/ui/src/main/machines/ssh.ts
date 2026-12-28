import { spawn } from 'node:child_process';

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

export interface Tunnel {
  /** Whether requests may still go through it. */
  isOpen: () => boolean;
  close: () => void;
}

/** What the machines need of `ssh`; the user's own program and configuration, never a key of ours. */
export interface MachineSsh {
  run: (address: string, command: string) => Promise<string>;
  tunnel: (
    address: string,
    localPort: number,
    remotePort: number,
    onClosed: () => void,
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

function spawnSsh(address: string, options: string[], command: string) {
  const { destination, port } = targetOf(address);
  const binary = resolveBinary('ssh');
  if (binary === null) {
    throw new SshError('This Mac has no ssh program.');
  }
  const child = spawn(
    binary,
    [
      '-T',
      // Nobody is here to answer: a question of ssh's own must be a failure.
      '-o',
      'BatchMode=yes',
      '-o',
      `ConnectTimeout=${CONNECT_TIMEOUT_S}`,
      // A connection shared with the user's terminal would outlive ours, or end with theirs.
      '-o',
      'ControlMaster=no',
      '-o',
      'ControlPath=none',
      '-o',
      'RemoteCommand=none',
      ...options,
      ...(port === null ? [] : ['-p', String(port)]),
      '--',
      destination,
      command,
    ],
    { env: neutralEnv(), stdio: ['pipe', 'pipe', 'pipe'] },
  );
  let stderr = '';
  child.stderr.setEncoding('utf8').on('data', (text: string) => {
    stderr = `${stderr}${text}`.slice(-MAX_OUTPUT_CHARS);
  });
  child.stdin.on('error', () => undefined);
  return { child, said: () => stderr };
}

function run(address: string, command: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const { child, said } = spawnSsh(address, [], command);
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
            ? new SshError(`Nothing answers at ${address}.`)
            : sshFailure(address, code, said()),
        );
      }
    });
  });
}

/**
 * Carries `localPort` of this Mac to `remotePort` of the machine's loopback.
 * The remote `cat` holds it open and ends with our end of its input, so a
 * tunnel never outlives the app, however the app went.
 */
function tunnel(
  address: string,
  localPort: number,
  remotePort: number,
  onClosed: () => void,
): Promise<Tunnel> {
  return new Promise((resolve, reject) => {
    const { child, said } = spawnSsh(
      address,
      [
        '-o',
        'ExitOnForwardFailure=yes',
        '-o',
        'ServerAliveInterval=10',
        '-o',
        'ServerAliveCountMax=2',
        '-L',
        `127.0.0.1:${localPort}:127.0.0.1:${remotePort}`,
      ],
      `echo ${TUNNEL_READY}; exec cat >/dev/null`,
    );
    let open = false;
    let stdout = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), RUN_TIMEOUT_MS);
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      if (open) {
        return;
      }
      stdout += text;
      if (stdout.includes(TUNNEL_READY)) {
        open = true;
        clearTimeout(timer);
        resolve({ isOpen: () => open, close: () => child.kill('SIGTERM') });
      }
    });
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (open) {
        open = false;
        onClosed();
      } else {
        reject(sshFailure(address, code, said()));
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
  if (/address already in use|cannot listen to port/i.test(stderr)) {
    return new SshError('The port for this machine is taken on this Mac.');
  }
  return new SshError(`Nothing answers at ${address}.`);
}
