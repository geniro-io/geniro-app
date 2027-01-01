import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { BadRequestException } from '@packages/common';

import { environment } from '../../../environments';
import { executableOnPath } from '../../agents/utils/executable-on-path';
import type { ManagedCommandResult } from '../../agents/utils/managed-command';
import {
  lastProgressLine,
  plainTerminalText,
} from '../../auth/utils/login-output';
import {
  CODE_COMMAND_RUNNER,
  type CodeCommandRunner,
  type CodeTool,
  type CodeToolName,
} from '../code-accounts.types';

/** Where Homebrew puts its programs, for a daemon started without the login shell's PATH. */
const HOMEBREW_DIRS = ['/opt/homebrew/bin', '/usr/local/bin'];

/**
 * `gh` renews a short-lived token while it answers, and one stopped in the
 * middle can lose the login, so nothing asked of it is cut short.
 */
const ANSWER_TIMEOUT_MS = 90_000;
const INSTALL_TIMEOUT_MS = 15 * 60_000;

/** An empty value reads as unset to both CLIs: their own stored logins are what is asked about, and neither prints its requests. */
export const STORED_LOGINS_ONLY = {
  DEBUG: '',
  GH_DEBUG: '',
  GLAB_DEBUG_HTTP: '',
  GH_TOKEN: '',
  GITHUB_TOKEN: '',
  GITLAB_TOKEN: '',
  GITLAB_ACCESS_TOKEN: '',
  OAUTH_TOKEN: '',
  NO_COLOR: '1',
};

/** What a `gh` too old to renew tokens says of the flag that stops it renewing them. */
const UNKNOWN_FLAG = /unknown flag/iu;

/** What a `gh` does with an account named to it, by its version. */
export interface GhAbilities {
  /** Reads an account's own token by its name rather than the active one's. */
  knowsAccounts: boolean;
  /**
   * Takes the token its settings file holds for an account before the active
   * account's in the Keychain, so a stand-in there keeps it off that one.
   */
  keepsToAccount: boolean;
  /**
   * How long it waits for the Keychain. It then says what it says of an account
   * that is signed out, so only a sooner answer means that.
   */
  keychainWaitMs: number;
}

const GH_WITH_ACCOUNTS = [2, 75] as const;
const GH_WAITS_A_MINUTE = [2, 97] as const;
const SHORT_KEYCHAIN_WAIT_MS = 3_000;
const GH_KEEPS_TO_ACCOUNT = [2, 103] as const;

export type CodeToolRunOptions = Partial<
  Pick<
    Parameters<CodeCommandRunner>[0],
    'stdin' | 'timeoutMs' | 'signal' | 'onOutput' | 'discardStdout' | 'env'
  >
>;

/** Finds, runs, installs and updates the user's `gh` and `glab`. */
@Injectable()
export class CodeToolsService {
  private readonly logger = new Logger(CodeToolsService.name);
  private readonly installs = new Set<CodeToolName>();
  private readonly installErrors = new Map<CodeToolName, string>();

  constructor(
    @Inject(CODE_COMMAND_RUNNER) private readonly command: CodeCommandRunner,
  ) {}

  async run(
    tool: CodeToolName,
    args: string[],
    options: CodeToolRunOptions = {},
  ): Promise<ManagedCommandResult> {
    const binary = this.find(tool);
    if (binary === null) {
      throw new BadRequestException(
        'CODE_TOOL_MISSING',
        `${tool} is not installed`,
      );
    }
    return this.command({
      timeoutMs: ANSWER_TIMEOUT_MS,
      ...options,
      label: `code-accounts:${tool}`,
      command: binary,
      args,
      env: { ...STORED_LOGINS_ONLY, ...options.env },
      endGroupOnExit: true,
    });
  }

  /** Reads a login `gh` holds without renewing its token. */
  async readLogin(
    args: string[],
    options: CodeToolRunOptions = {},
  ): Promise<ManagedCommandResult> {
    const said = await this.run('gh', [...args, '--no-refresh'], options);
    return UNKNOWN_FLAG.test(said.stderr)
      ? this.run('gh', args, options)
      : said;
  }

  async describe(tool: CodeToolName): Promise<CodeTool> {
    return {
      state:
        this.find(tool) === null
          ? 'missing'
          : tool === 'gh' && (await this.ghAbilities())?.knowsAccounts === false
            ? 'outdated'
            : 'ready',
      canInstall: this.find('brew') !== null,
      installing: this.installs.has(tool),
      installError: this.installErrors.get(tool) ?? null,
    };
  }

  /** Starts Homebrew and answers at once; a press while it runs joins it. */
  async install(tool: CodeToolName): Promise<CodeTool> {
    const brew = this.find('brew');
    if (brew === null) {
      throw new BadRequestException(
        'HOMEBREW_MISSING',
        'Homebrew is not installed',
      );
    }
    if (!this.installs.has(tool)) {
      this.installs.add(tool);
      this.installErrors.delete(tool);
      void this.brew(
        brew,
        this.find(tool) === null ? 'install' : 'upgrade',
        tool,
      );
    }
    return this.describe(tool);
  }

  private async brew(
    brew: string,
    verb: 'install' | 'upgrade',
    tool: CodeToolName,
  ): Promise<void> {
    const result = await this.command({
      label: `code-accounts:brew-${verb}`,
      command: brew,
      args: [verb, tool],
      env: {
        NONINTERACTIVE: '1',
        HOMEBREW_NO_ENV_HINTS: '1',
        HOMEBREW_NO_COLOR: '1',
      },
      timeoutMs: INSTALL_TIMEOUT_MS,
      keepOutput: 'tail',
    });
    if (result.code !== 0 || this.find(tool) === null) {
      const said = lastProgressLine(plainTerminalText(result.output ?? ''));
      this.installErrors.set(
        tool,
        result.timedOut
          ? 'Homebrew did not finish in time.'
          : (said ?? result.spawnError ?? 'Homebrew did not finish.'),
      );
      this.logger.warn(`brew ${verb} ${tool} failed: ${said ?? 'no output'}`);
    }
    this.installs.delete(tool);
  }

  /** Null when the version of `gh` cannot be told. */
  async ghAbilities(): Promise<GhAbilities | null> {
    const { stdout } = await this.run('gh', ['--version']);
    const version = /\bversion (\d+)\.(\d+)/u.exec(stdout);
    if (version === null) {
      return null;
    }
    const [major, minor] = [Number(version[1]), Number(version[2])];
    const since = ([first, second]: readonly [number, number]): boolean =>
      major > first || (major === first && minor >= second);
    return {
      knowsAccounts: since(GH_WITH_ACCOUNTS),
      keepsToAccount: since(GH_KEEPS_TO_ACCOUNT),
      keychainWaitMs: since(GH_WAITS_A_MINUTE)
        ? 60_000
        : SHORT_KEYCHAIN_WAIT_MS,
    };
  }

  /** Whether `gh` answered after `tookMs` without giving up on the Keychain, so a missing login is truly missing. */
  async ghStillWaited(tookMs: number): Promise<boolean> {
    const abilities = await this.ghAbilities();
    return tookMs < (abilities?.keychainWaitMs ?? SHORT_KEYCHAIN_WAIT_MS);
  }

  find(program: CodeToolName | 'brew'): string | null {
    return executableOnPath(
      program,
      [
        // Before the older one a server's distribution may have.
        ...(environment.windowless ? [join(homedir(), '.local', 'bin')] : []),
        process.env.PATH ?? '',
        ...HOMEBREW_DIRS,
      ].join(delimiter),
    );
  }
}
