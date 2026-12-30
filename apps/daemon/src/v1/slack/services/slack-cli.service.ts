import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  closeSync,
  constants,
  existsSync,
  openSync,
  readFileSync,
  readSync,
} from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { Inject, Injectable } from '@nestjs/common';

import { ProcessRegistry } from '../../agents/services/process-registry';
import {
  type ManagedCommandResult,
  runManagedCommand,
} from '../../agents/utils/managed-command';
import { redactSecrets, registerSecret } from '../../diagnostics/utils/redact';
import {
  SLACK_CLI_FOLDER,
  SLACK_CLI_SOURCE,
  type SlackTokens,
} from '../slack.types';
import { SLACK_APP_MANIFEST } from '../utils/slack-app';
import type {
  SlackCliArchive,
  SlackCliSource,
} from '../utils/slack-cli-release';
import { registerTokens } from './slack-secrets.service';

const CALL_MS = 60_000;
const DEPLOY_MS = 3 * 60_000;
const DOWNLOAD_MS = 5 * 60_000;
/** Longer than the two tokens and their line ends ever are. */
const HANDED_OVER_BYTES = 4096;
const HAND_OVER = 'hand-over.sh';
const PIPE = 'tokens';

/** Who signed the tool in, by Slack's own ids. */
export interface SlackCliLogin {
  teamId: string;
  userId: string;
}

export type SlackCliDeploy =
  | { kind: 'tokens'; tokens: SlackTokens }
  | { kind: 'approval'; appId: string | null };

export class SlackCliError extends Error {
  constructor(
    /** Slack's own word for the refusal, or the tool's; null when it gave none. */
    readonly code: string | null,
    message: string,
    readonly appId: string | null = null,
  ) {
    super(message);
  }
}

/**
 * Slack's own command-line tool, which makes and installs the user's app. It
 * is fetched at a press, runs signed in for one setup inside a folder of its
 * own, and goes with that folder.
 */
@Injectable()
export class SlackCliService {
  constructor(
    @Inject(SLACK_CLI_SOURCE) private readonly source: SlackCliSource,
    @Inject(SLACK_CLI_FOLDER) private readonly folder: string,
    private readonly processes: ProcessRegistry,
  ) {}

  /** The tool in place, with an empty folder to be signed in from. */
  async prepare(signal: AbortSignal): Promise<void> {
    if (this.source === null) {
      throw new SlackCliError(
        null,
        'Slack’s tool is not made for this computer. Set Slack up by hand',
      );
    }
    if ('archive' in this.source && !existsSync(this.program)) {
      await this.install(this.source.archive, signal);
    }
    await rm(this.session, { recursive: true, force: true });
    for (const name of ['home', 'config', 'project/.slack']) {
      await mkdir(join(this.session, name), { recursive: true, mode: 0o700 });
    }
  }

  /** The command the user sends in Slack to sign the tool in. */
  async ticket(signal: AbortSignal): Promise<string> {
    const { stdout } = await this.did(['login', '--no-prompt'], { signal });
    const ticket = /\/slackauthticket (\S+)/.exec(stdout)?.[1];
    if (ticket === undefined) {
      throw new SlackCliError(null, 'Slack’s tool gave no command');
    }
    registerSecret(ticket, 'Slack sign-in ticket');
    return ticket;
  }

  async login(
    ticket: string,
    challenge: string,
    signal: AbortSignal,
  ): Promise<SlackCliLogin> {
    await this.did(['login', '--ticket', ticket, '--challenge', challenge], {
      signal,
    });
    const { stdout, stderr } = await this.did(['auth', 'list'], { signal });
    const listed = `${stdout}\n${stderr}`;
    const teamId = /Team ID: ([A-Z0-9]+)/.exec(listed)?.[1];
    const userId = /User ID: ([A-Z0-9]+)/.exec(listed)?.[1];
    if (teamId === undefined || userId === undefined) {
      // The tool ends well, and signed out, where the code was not confirmed yet.
      throw new SlackCliError('invalid_challenge', 'nobody is signed in');
    }
    return { teamId, userId };
  }

  /** Make the app, install it and take its two tokens, which only ever pass through a pipe. */
  async deploy(
    teamId: string,
    created: () => void,
    signal: AbortSignal,
  ): Promise<SlackCliDeploy> {
    const pipe = await this.project();
    try {
      const result = await this.run(
        [
          'deploy',
          '--team',
          teamId,
          '--app',
          'deployed',
          '--hide-triggers',
          '--force',
        ],
        {
          signal,
          timeoutMs: DEPLOY_MS,
          onOutput: (line) => {
            if (line.includes('Installing "')) {
              created();
            }
          },
        },
      );
      const tokens = handedOver(pipe);
      if (tokens !== null) {
        return { kind: 'tokens', tokens };
      }
      const appId = await this.appId();
      if (/request to install the app is pending/i.test(result.stdout)) {
        return { kind: 'approval', appId };
      }
      throw refusalOf(result, appId);
    } finally {
      closeSync(pipe);
    }
  }

  async deleteApp(appId: string): Promise<void> {
    await this.did(['app', 'delete', '--app', appId, '--force'], {});
  }

  /**
   * Whether Slack took the sign-in back. The tool drops its own copy only once
   * Slack did, so while this is false the same sign-in can be tried again.
   */
  async signOut(): Promise<boolean> {
    for (let tries = 0; this.signedIn() && tries < 2; tries += 1) {
      await this.run(['logout', '--all'], {});
    }
    return !this.signedIn();
  }

  /** When the sign-in that stands runs out by itself; null when the tool does not say. */
  signInEndsAt(): Date | null {
    const [, seconds] = /"exp":\s*(\d+)/.exec(this.credentials()) ?? [];
    return seconds === undefined ? null : new Date(Number(seconds) * 1000);
  }

  /** Whether a sign-in of the tool stands in its folder: the file itself is there from the first call on. */
  signedIn(): boolean {
    return this.credentials().includes('"token"');
  }

  private credentials(): string {
    const file = join(this.session, 'config', 'credentials.json');
    return existsSync(file) ? readFileSync(file, 'utf8') : '';
  }

  /** Nothing of the tool stays on this Mac, its sign-in included. */
  async remove(): Promise<void> {
    await rm(this.folder, { recursive: true, force: true });
  }

  private get program(): string {
    return this.source !== null && 'program' in this.source
      ? this.source.program
      : join(this.folder, 'bin', 'slack');
  }

  private get session(): string {
    return join(this.folder, 'session');
  }

  private async install(
    archive: SlackCliArchive,
    signal: AbortSignal,
  ): Promise<void> {
    const bytes = await download(archive, signal);
    await mkdir(this.folder, { recursive: true, mode: 0o700 });
    const packed = join(this.folder, 'slack-cli.tar.gz');
    await writeFile(packed, bytes, { mode: 0o600 });
    const { code } = await runManagedCommand({
      label: 'slack:unpack',
      command: '/usr/bin/tar',
      args: ['-xzf', packed, '-C', this.folder],
      timeoutMs: CALL_MS,
      processes: this.processes,
      signal,
    });
    await rm(packed, { force: true });
    if (code !== 0 || !existsSync(this.program)) {
      await this.remove();
      throw new SlackCliError(null, 'Slack’s tool could not be unpacked');
    }
  }

  /** What the tool deploys: the manifest, and a script that hands the tokens over. The pipe is held open here, so what is written in it stays in memory. */
  private async project(): Promise<number> {
    const folder = join(this.session, 'project');
    for (const [name, content] of [
      ['manifest.json', JSON.stringify(SLACK_APP_MANIFEST)],
      ['.slack/config.json', JSON.stringify({ manifest: { source: 'local' } })],
      [
        '.slack/hooks.json',
        JSON.stringify({ hooks: { deploy: `sh ${HAND_OVER}` } }),
      ],
      [
        HAND_OVER,
        `printf '%s\\n%s\\n' "$SLACK_APP_TOKEN" "$SLACK_BOT_TOKEN" > ${PIPE}\n`,
      ],
    ] as const) {
      await writeFile(join(folder, name), content, { mode: 0o600 });
    }
    await rm(join(folder, PIPE), { force: true });
    const { code } = await runManagedCommand({
      label: 'slack:pipe',
      command: '/usr/bin/mkfifo',
      args: ['-m', '600', join(folder, PIPE)],
      timeoutMs: CALL_MS,
      processes: this.processes,
    });
    if (code !== 0) {
      throw new SlackCliError(null, 'the folder of Slack’s tool is not usable');
    }
    return openSync(
      join(folder, PIPE),
      constants.O_RDWR | constants.O_NONBLOCK,
    );
  }

  private async appId(): Promise<string | null> {
    const apps = await readFile(
      join(this.session, 'project', '.slack', 'apps.json'),
      'utf8',
    ).catch(() => '');
    return /"app_id":\s*"(A[A-Z0-9]+)"/.exec(apps)?.[1] ?? null;
  }

  private async did(
    args: string[],
    options: { signal?: AbortSignal },
  ): Promise<ManagedCommandResult> {
    const result = await this.run(args, options);
    if (result.code !== 0) {
      throw refusalOf(result, null);
    }
    return result;
  }

  private run(
    args: string[],
    options: {
      signal?: AbortSignal;
      timeoutMs?: number;
      onOutput?: (line: string) => void;
    },
  ): Promise<ManagedCommandResult> {
    return runManagedCommand({
      timeoutMs: CALL_MS,
      ...options,
      label: 'slack:cli',
      command: this.program,
      args: [
        ...args,
        '--config-dir',
        join(this.session, 'config'),
        '--skip-update',
        '--no-color',
      ],
      cwd: join(this.session, 'project'),
      processes: this.processes,
      endGroupOnExit: true,
      env: {
        HOME: join(this.session, 'home'),
        SHELL: '/bin/sh',
      },
      spawn: (command, commandArgs, spawnOptions) =>
        spawn(command, commandArgs, {
          ...spawnOptions,
          env: { ...withoutSlack(spawnOptions.env), ...CLI_ENV },
        }),
    });
  }
}

/** No telemetry, no self-update, and a workspace where an admin approves apps is asked without a question in a terminal. */
const CLI_ENV = {
  SLACK_DISABLE_TELEMETRY: '1',
  SLACK_SKIP_UPDATE: '1',
  SLACK_AUTO_REQUEST_AAA: '1',
};

/** The tool keeps a token it finds in its environment and hands that one over instead of the new app's. */
function withoutSlack(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(env).filter(([name]) => !name.startsWith('SLACK_')),
  );
}

function handedOver(pipe: number): SlackTokens | null {
  const buffer = Buffer.alloc(HANDED_OVER_BYTES);
  let read = 0;
  try {
    read = readSync(pipe, buffer);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EAGAIN') {
      throw error;
    }
  }
  const [appToken = '', botToken = ''] = buffer
    .toString('utf8', 0, read)
    .split('\n');
  buffer.fill(0);
  if (appToken === '' || botToken === '') {
    return null;
  }
  const tokens = { appToken, botToken };
  registerTokens(tokens);
  return tokens;
}

function refusalOf(
  { stdout, stderr, timedOut, spawnError }: ManagedCommandResult,
  appId: string | null,
): SlackCliError {
  if (timedOut || spawnError !== undefined) {
    return new SlackCliError(
      null,
      timedOut
        ? 'Slack did not answer in time'
        : 'Slack’s tool could not be started',
      appId,
    );
  }
  const [, words, code] =
    /^\W*(.*?) \(([a-z][a-z0-9_]+)\)\s*$/m.exec(`${stderr}\n${stdout}`) ?? [];
  return new SlackCliError(
    code ?? null,
    words === undefined
      ? 'Slack’s tool stopped without saying why'
      : redactSecrets(words),
    appId,
  );
}

async function download(
  { url, bytes, sha256 }: SlackCliArchive,
  signal: AbortSignal,
): Promise<Buffer> {
  let content: Buffer;
  try {
    const response = await fetch(url, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(DOWNLOAD_MS)]),
    });
    if (!response.ok || response.body === null) {
      throw new Error(`HTTP ${response.status}`);
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > bytes) {
        break;
      }
      chunks.push(chunk);
    }
    content = Buffer.concat(chunks);
  } catch {
    throw new SlackCliError(null, 'Slack’s tool could not be downloaded');
  }
  if (createHash('sha256').update(content).digest('hex') !== sha256) {
    throw new SlackCliError(
      null,
      'The download is not the tool Slack published, so Geniro did not run it',
    );
  }
  return content;
}
