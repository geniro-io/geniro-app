import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { connect, Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { parseSshAddress, type SshTarget } from '../../../shared/machines';
import { neutralEnv } from '../../probe-env';
import { resolveBinary } from '../../resolve-binary';
import {
  AnswerLostError,
  MachineError,
  type MachineWay,
  NoAnswerError,
  type TerminalProgram,
  type Tunnel,
} from '../machine-way';
import type { Keyring } from './keyring';
import { enterWith, type SshAccess, type SshEntry } from './ssh-entry';

/** Long enough for a slow handshake, short enough that a dead address is told soon. */
const RUN_TIMEOUT_MS = 20_000;
const CONNECT_TIMEOUT_S = 10;
/** A terminal app may take its time to start; the key is let go of after that. */
const TERMINAL_START_MS = 80_000;
const TUNNEL_READY = 'geniro-tunnel-ready';
const MAX_OUTPUT_CHARS = 64_000;

/** What makes a new line on a server. */
export const CONNECT_COMMAND = 'geniro connect';

/** Where a machine is and what lets this Mac in. */
export interface SshDoor {
  address: string;
  access: SshAccess;
}

/** The user's own `ssh` program, with their configuration or with a key of ours, never both. */
export class SshWay implements MachineWay {
  readonly accessId: string | null;

  constructor(
    private readonly door: SshDoor,
    private readonly keyring: Keyring,
  ) {
    this.accessId = door.access.by === 'geniro-key' ? door.access.keyId : null;
  }

  asks(problem: string, command: string): MachineError {
    return asks(this.door, problem, command);
  }

  async run(
    command: string,
    {
      signal,
      input = '',
      timeoutMs = RUN_TIMEOUT_MS,
    }: { signal: AbortSignal; input?: string; timeoutMs?: number },
  ): Promise<string> {
    const entry = await enterWith(this.door.access, this.keyring, signal);
    try {
      return await this.runIn(entry, command, { input, signal, timeoutMs });
    } finally {
      entry.leave();
    }
  }

  private runIn(
    entry: SshEntry,
    command: string,
    {
      input,
      signal,
      timeoutMs,
    }: { input: string; signal: AbortSignal; timeoutMs: number },
  ): Promise<string> {
    return new Promise((resolve, reject) => {
      const { child, said } = this.spawn(entry, NOT_SHARED, command, signal);
      child.stdin.end(input);
      let stdout = '';
      let timedOut = false;
      child.stdout.setEncoding('utf8').on('data', (text: string) => {
        stdout = `${stdout}${text}`.slice(-MAX_OUTPUT_CHARS);
      });
      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, timeoutMs);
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
              ? new AnswerLostError(`Nothing answers at ${this.door.address}.`)
              : sshFailure(this.door, code, said()),
          );
        }
      });
    });
  }

  async terminal(
    command: string,
    signal: AbortSignal,
  ): Promise<TerminalProgram> {
    const entry = await enterWith(this.door.access, this.keyring, signal);
    setTimeout(entry.leave, TERMINAL_START_MS).unref();
    return {
      file: sshBinary(),
      args: this.argsOf(entry, {
        terminal: true,
        // Here somebody is there to answer.
        options: ['BatchMode=no', ...NOT_SHARED, ...ENDS_WITH_THE_LINE],
        command,
      }),
    };
  }

  /**
   * Carries a socket of this Mac, in a folder only this user may enter, to
   * `remotePort` of the machine's loopback. The forwarding is asked of a running
   * connection of our own: named on its command line, it would go with the ones
   * `ClearAllForwardings` takes out of the user's config. The remote `cat` holds
   * the connection open and ends with our end of its input, so a tunnel never
   * outlives the app, however the app went.
   */
  async tunnel(
    remotePort: number,
    onClosed: () => void,
    signal: AbortSignal,
  ): Promise<Tunnel> {
    const entry = await enterWith(this.door.access, this.keyring, signal);
    const folder = mkdtempSync(join(tmpdir(), 'geniro-'));
    const control = join(folder, 'c');
    const socket = join(folder, 's');
    const cleared = (): void =>
      rmSync(folder, { recursive: true, force: true });
    try {
      const { child, ended } = await this.connect(entry, control, signal);
      try {
        await forward(control, `${socket}:127.0.0.1:${remotePort}`, signal);
      } catch (error) {
        child.kill('SIGTERM');
        throw error;
      }
      let open = true;
      const ports = new Map<number, Promise<string>>();
      /** Listens on a socket of its own for each port, opened with the first connection to it. */
      const wayTo = (port: number): Promise<string> => {
        const known = ports.get(port);
        if (known !== undefined) {
          return known;
        }
        const path = join(folder, `p${port}`);
        // By name: a server there may listen on ::1 alone.
        const made = forward(control, `${path}:localhost:${port}`, signal).then(
          () => path,
        );
        ports.set(port, made);
        made.catch(() => ports.delete(port));
        return made;
      };
      void ended.then(() => {
        open = false;
        cleared();
        onClosed();
      });
      return {
        isOpen: () => open,
        connect: () => connect(socket),
        dial: (port) => {
          const dialled = new Socket();
          wayTo(port).then(
            (path) => {
              if (!dialled.destroyed) {
                dialled.connect(path);
              }
            },
            (error: unknown) => dialled.destroy(error as Error),
          );
          return dialled;
        },
        close: () => {
          open = false;
          child.kill('SIGTERM');
        },
      };
    } catch (error) {
      cleared();
      throw error;
    } finally {
      // The key let us in; the connection goes on without it.
      entry.leave();
    }
  }

  private connect(entry: SshEntry, control: string, signal: AbortSignal) {
    return new Promise<{
      child: ReturnType<SshWay['spawn']>['child'];
      ended: Promise<void>;
    }>((resolve, reject) => {
      const { child, said } = this.spawn(
        entry,
        ['ControlMaster=yes', `ControlPath=${control}`, ...ENDS_WITH_THE_LINE],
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
          reject(sshFailure(this.door, code, said()));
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

  private spawn(
    entry: SshEntry,
    options: readonly string[],
    command: string,
    signal: AbortSignal,
  ) {
    const child = spawn(
      sshBinary(),
      this.argsOf(entry, { terminal: false, options, command }),
      { env: neutralEnv(), stdio: ['pipe', 'pipe', 'pipe'], signal },
    );
    let stderr = '';
    child.stderr.setEncoding('utf8').on('data', (text: string) => {
      stderr = `${stderr}${text}`.slice(-MAX_OUTPUT_CHARS);
    });
    child.stdin.on('error', () => undefined);
    return { child, said: () => stderr };
  }

  private argsOf(
    entry: SshEntry,
    {
      terminal,
      options,
      command,
    }: { terminal: boolean; options: readonly string[]; command: string },
  ): string[] {
    const { destination, port } = targetOf(this.door.address);
    return [
      ...entry.config,
      terminal ? '-t' : '-T',
      // ssh takes the first word it is told on anything.
      ...[
        ...options,
        ...SSH_LIMITS,
        ...entry.options,
        `ConnectTimeout=${CONNECT_TIMEOUT_S}`,
      ].flatMap((option) => ['-o', option]),
      ...(port === null ? [] : ['-p', String(port)]),
      '--',
      destination,
      command,
    ];
  }
}

const NOT_SHARED = ['ControlMaster=no', 'ControlPath=none'];

/** A line that went dead is noticed, not waited on for ever. */
const ENDS_WITH_THE_LINE = ['ServerAliveInterval=10', 'ServerAliveCountMax=2'];

function targetOf(address: string): SshTarget {
  const target = parseSshAddress(address);
  if (target === null) {
    throw new MachineError(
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
    throw new MachineError('This Mac has no ssh program.');
  }
  return binary;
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
        reject(new MachineError('ssh could not open the way there.'));
      }
    });
  });
}

/** The machine is there, and does not let this key in. */
export class KeyRefusedError extends MachineError {}

/** What answers holds another key than the machine that is meant, so nothing was sent to it. */
export class OtherHostError extends MachineError {}

/** ssh's own words for a connection that was never made, so nothing was asked of the machine. */
const NEVER_CONNECTED =
  /connect to (?:host|address) .+ port \d+: |could not resolve hostname|connection timed out during banner exchange/i;

/** `ssh` ends with 255 for a failure of its own, and with the remote command's code otherwise. */
export function sshFailure(
  { address, access }: SshDoor,
  code: number | null,
  stderr: string,
): MachineError {
  const last = stderr.trim().split('\n').at(-1)?.trim() ?? '';
  if (code === 127) {
    return new MachineError(
      'Geniro is not installed on this machine, or not for this user.',
    );
  }
  if (code !== 255 && code !== null) {
    return last.startsWith('Geniro is not running here')
      ? asks(
          { address, access },
          'Geniro is not running on this machine.',
          'sudo systemctl start geniro',
        )
      : new MachineError(last || `The machine answered with code ${code}.`);
  }
  const usersOwn = access.by === 'user-ssh';
  if (/host key verification failed/i.test(stderr)) {
    if (!usersOwn) {
      return new OtherHostError(
        `Another computer answers at ${address}, not the one you added. Nothing was sent to it.`,
      );
    }
    return /identification has changed/i.test(stderr)
      ? new OtherHostError(
          'This address answers with another key than before. Check that it is still your machine.',
        )
      : new MachineError(
          'This Mac has not met this machine yet. Connect once in Terminal and confirm its key.',
          `ssh ${sshWords(address)}`,
        );
  }
  if (/permission denied/i.test(stderr)) {
    return usersOwn
      ? new KeyRefusedError(
          'The machine did not accept your SSH key. A connection that asks for a password does not work here.',
          `ssh-copy-id ${sshWords(address)}`,
        )
      : new KeyRefusedError(
          'This machine does not let this Mac in any more. Make a new line there and paste it in Add machine: its chats stay.',
          CONNECT_COMMAND,
        );
  }
  const Silence = NEVER_CONNECTED.test(stderr)
    ? NoAnswerError
    : AnswerLostError;
  return new Silence(`Nothing answers at ${address}.`);
}

/** The command as the user can type it: from this Mac through their own ssh, or on the machine itself. */
function asks(
  { address, access }: SshDoor,
  problem: string,
  command: string,
): MachineError {
  if (access.by === 'user-ssh') {
    return new MachineError(
      problem,
      `ssh -t ${sshWords(address)} ${shellWord(command)}`,
    );
  }
  return new MachineError(`${problem} Run this there:`, command);
}

/** One argument for a shell. */
export function shellWord(value: string): string {
  return `'${value.replaceAll("'", `'\\''`)}'`;
}
