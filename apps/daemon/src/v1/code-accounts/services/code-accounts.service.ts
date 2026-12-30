import { Injectable } from '@nestjs/common';

import { CodeAccountService } from '../../agents/services/code-account.service';
import { codeAccountEnv } from '../../agents/utils/code-account-env';
import { parsePullRequestUrl } from '../../agents/utils/pull-request-ref';
import type {
  CodeAccess,
  CodeAccounts,
  CodeActionResult,
  CodeSignOut,
  GithubAccount,
  GitlabServer,
  ResolveCodeAccounts,
  ResolvedCodeAccounts,
} from '../code-accounts.types';
import { GITHUB_HOST } from '../code-accounts.types';
import { parseGithubStatus } from '../utils/github-status';
import { parseGitlabStatus } from '../utils/gitlab-status';
import { CodeToolsService } from './code-tools.service';
import { GithubAccountService } from './github-account.service';

/** What a `gh` too old to renew tokens says of the flag that stops it renewing them. */
const UNKNOWN_FLAG = /unknown flag/iu;

/** `gh` reached GitHub and was refused, or holds no token to ask with: the login is what is wrong. */
const LOGIN_REFUSED = /HTTP 401|gh auth login/u;

/**
 * The user's GitHub accounts and GitLab servers, read from `gh` and `glab` on
 * every ask: geniro keeps no list of its own and never sees a token.
 */
@Injectable()
export class CodeAccountsService {
  private reading: Promise<CodeAccounts> | null = null;

  constructor(
    private readonly tools: CodeToolsService,
    private readonly github: GithubAccountService,
    private readonly chosen: CodeAccountService,
  ) {}

  /** Two screens asking at once share one reading. */
  list(): Promise<CodeAccounts> {
    this.reading ??= this.read().finally(() => {
      this.reading = null;
    });
    return this.reading;
  }

  async signOut(target: CodeSignOut): Promise<CodeActionResult> {
    const { code } =
      target.host === 'github'
        ? await this.tools.run('gh', [
            'auth',
            'logout',
            '--hostname',
            GITHUB_HOST,
            '--user',
            target.login,
          ])
        : await this.tools.run('glab', [
            'auth',
            'logout',
            '--hostname',
            target.server,
          ]);
    if (target.host === 'github') {
      this.github.forgetAccess();
      // Threads at work under it are refused from now on, not moved to the active account.
      await this.github.prepare(target.login);
    }
    return code === 0
      ? { ok: true, message: null }
      : { ok: false, message: 'The sign-out did not finish.' };
  }

  async access(repository: string): Promise<CodeAccess> {
    const accounts = (await this.githubAccounts()) ?? [];
    return {
      accounts: await this.github.pushAccess(
        accounts.map(({ login }) => login),
        repository,
      ),
    };
  }

  /** Whose account Electron main's own `gh` and git calls act as; it starts them with an env of its own, so nothing is inherited here. */
  async resolve(
    target: ResolveCodeAccounts,
  ): Promise<ResolvedCodeAccounts['envs']> {
    const logins =
      target.kind === 'folder'
        ? [await this.chosen.loginOfFolder(target.folder)]
        : await Promise.all(
            target.urls.map((url) => {
              const ref = parsePullRequestUrl(url);
              return ref === null
                ? null
                : this.chosen.loginOfPullRequest(ref, target.as);
            }),
          );
    const envs = new Map<string | null, Record<string, string>>();
    for (const login of new Set(logins)) {
      const account = await this.chosen.ofLogin(login);
      if (account !== null) {
        envs.set(login, codeAccountEnv(account, {}));
      }
    }
    return logins.map((login) => envs.get(login) ?? null);
  }

  private async read(): Promise<CodeAccounts> {
    const [github, gitlab] = await Promise.all([
      this.readGithub(),
      this.readGitlab(),
    ]);
    return { github, gitlab };
  }

  private async readGithub(): Promise<CodeAccounts['github']> {
    const tool = await this.tools.describe('gh');
    const chosen = await this.github.defaultLogin().catch(() => undefined);
    return {
      tool,
      accounts: tool.state === 'missing' ? [] : await this.githubAccounts(),
      defaultLogin: chosen ?? null,
      defaultUnread: chosen === undefined,
    };
  }

  private async readGitlab(): Promise<CodeAccounts['gitlab']> {
    const tool = await this.tools.describe('glab');
    if (tool.state === 'missing') {
      return { tool, servers: [] };
    }
    const servers = await this.gitlabServers();
    return servers === 'outdated'
      ? { tool: { ...tool, state: 'outdated' }, servers: null }
      : { tool, servers };
  }

  async gitlabServers(): Promise<GitlabServer[] | 'outdated' | null> {
    return parseGitlabStatus(
      await this.tools.run('glab', [
        'auth',
        'status',
        '--all',
        '--output',
        'json',
      ]),
    );
  }

  async githubAccounts(): Promise<GithubAccount[] | null> {
    const ask = ['auth', 'status', '--hostname', GITHUB_HOST];
    let said = await this.tools.run('gh', [...ask, '--no-refresh']);
    if (UNKNOWN_FLAG.test(said.stderr)) {
      said = await this.tools.run('gh', ask);
    }
    const output = `${said.stdout}\n${said.stderr}`;
    if (output.trim() === '') {
      return null;
    }
    const accounts = parseGithubStatus(output);
    // Offline, `gh` calls every token invalid.
    return accounts.some(({ state }) => state === 'signed-out') &&
      !(await this.githubAnswers())
      ? accounts.map((account) =>
          account.state === 'signed-out'
            ? { ...account, state: 'unread' }
            : account,
        )
      : accounts;
  }

  private async githubAnswers(): Promise<boolean> {
    const { code, stderr } = await this.tools.run('gh', [
      'api',
      'user',
      '--hostname',
      GITHUB_HOST,
      '--jq',
      '.id',
    ]);
    return code === 0 || LOGIN_REFUSED.test(stderr);
  }
}
