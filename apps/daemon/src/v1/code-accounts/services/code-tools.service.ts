import { delimiter } from 'node:path';

import { Inject, Injectable, Logger } from '@nestjs/common';
import { BadRequestException } from '@packages/common';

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
const STORED_LOGINS_ONLY = {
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

/** The first `gh` that reads an account's own token by its name rather than the active one's. */
const GH_WITH_ACCOUNTS = [2, 75] as const;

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
          : tool === 'gh' && (await this.ghKnowsAccounts()) === false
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

  /** Whether `gh` reads an account's own token by its name; null when its version cannot be told. */
  async ghKnowsAccounts(): Promise<boolean | null> {
    const { stdout } = await this.run('gh', ['--version']);
    const version = /\bversion (\d+)\.(\d+)/u.exec(stdout);
    if (version === null) {
      return null;
    }
    const [major, minor] = [Number(version[1]), Number(version[2])];
    return (
      major > GH_WITH_ACCOUNTS[0] ||
      (major === GH_WITH_ACCOUNTS[0] && minor >= GH_WITH_ACCOUNTS[1])
    );
  }

  find(program: CodeToolName | 'brew'): string | null {
    return executableOnPath(
      program,
      [process.env.PATH ?? '', ...HOMEBREW_DIRS].join(delimiter),
    );
  }
}
