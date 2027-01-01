import { randomUUID } from 'node:crypto';

import { Injectable, Logger } from '@nestjs/common';
import { NotFoundException } from '@packages/common';

import { environment } from '../../../environments';
import {
  firstUrlIn,
  lastProgressLine,
  plainTerminalText,
} from '../../auth/utils/login-output';
import { maskWhile, redactSecrets } from '../../diagnostics/utils/redact';
import {
  CODE_SIGN_IN_TIMEOUT_MS,
  type CodeActionResult,
  type CodeSignInSession,
  type CodeTokenSignIn,
  type CodeToolName,
  GITHUB_HOST,
  type StartCodeSignIn,
} from '../code-accounts.types';
import { CodeAccountsService } from './code-accounts.service';
import { CodeToolsService } from './code-tools.service';
import { GithubAccountService } from './github-account.service';

/** How long a start waits for the code before answering without it. */
const CODE_WAIT_MS = 6_000;
const CODE_POLL_MS = 100;
/** How often the active account is read again while a GitHub sign-in waits. */
const ACTIVE_POLL_MS = 2_000;
/** How long an ended session stays readable, so a poll sees how it ended. */
const ENDED_KEPT_MS = 10 * 60_000;
const OUTPUT_KEPT_CHARS = 16_384;

/** Git reaches the server by what `glab` holds, for this server alone. */
export const GLAB_FOR_GIT = [
  '--git-protocol',
  'https',
  '--setup-git-credential-helper',
] as const;

export const ONE_TIME_CODE =
  /one-time code\W+(?<code>[A-Z0-9]{3,}(?:-[A-Z0-9]{3,})*)/iu;
export const SIGNED_IN_AS = /Logged in as (?<login>\S+)/u;

/** `glab` naming the server as what cannot give a code: it is older than 17.9, or knows no `glab` application. */
const SERVER_GIVES_NO_CODE = /17\.9|client[ _]?id|device grant|administrator/iu;

interface SignInRun {
  session: CodeSignInSession;
  abort: AbortController;
  output: string;
  /** The account `gh` used last, by every reading that cannot be this sign-in's own doing. */
  activeBefore: string | null;
  /** An account seen active once, which this sign-in may have made so itself. */
  seenOnce: string | null;
}

/**
 * Signs the user in to GitHub or a GitLab server with a one-time code: `gh` or
 * `glab` does the sign-in and keeps the login, and this shows its code. One
 * session per host, which a second press joins.
 */
@Injectable()
export class CodeSignInService {
  private readonly logger = new Logger(CodeSignInService.name);
  private readonly runs = new Map<string, SignInRun>();
  /** By server, the last token sign-in there: the next one starts from what it left. */
  private readonly tokenSignIns = new Map<string, Promise<unknown>>();
  private readonly gitlabListeners = new Set<(server: string) => void>();

  constructor(
    private readonly tools: CodeToolsService,
    private readonly accounts: CodeAccountsService,
    private readonly github: GithubAccountService,
  ) {}

  /** Told each GitLab server `glab` of this computer was signed in to here. */
  onGitlabSignedIn(listener: (server: string) => void): void {
    this.gitlabListeners.add(listener);
  }

  async start(target: StartCodeSignIn): Promise<CodeSignInSession> {
    const server = target.host === 'github' ? GITHUB_HOST : target.server;
    const running = [...this.runs.values()].find(
      ({ session }) =>
        session.server === server && session.status === 'waiting',
    );
    if (running !== undefined) {
      return this.withCode(running);
    }
    const run: SignInRun = {
      session: {
        id: randomUUID(),
        host: target.host,
        server,
        status: 'waiting',
        code: null,
        url: null,
        message: null,
        needsToken: false,
      },
      abort: new AbortController(),
      output: '',
      activeBefore: null,
      seenOnce: null,
    };
    this.runs.set(run.session.id, run);
    // Not awaited: the sign-in outlives this request, and its end settles the session.
    void this.signIn(run).catch((err: unknown) => {
      this.logger.warn(`sign-in to ${server} failed: ${String(err)}`);
      this.end(run, 'failed', 'The sign-in could not be started.');
    });
    return this.withCode(run);
  }

  status(id: string): CodeSignInSession {
    return this.mustFind(id).session;
  }

  cancel(id: string): CodeSignInSession {
    const run = this.mustFind(id);
    if (run.session.status === 'waiting') {
      this.end(run, 'cancelled', null);
      run.abort.abort();
    }
    return run.session;
  }

  /**
   * Signs in to a server that gives no code. The token goes to `glab` on stdin
   * and is kept nowhere. `glab` drops the login it has there and stores the new
   * one before it asks the server, so a login that works, or may work, is never
   * replaced, and what `glab` made of the token is read back. One at a time
   * for a server, or two could both find it empty and one undo the other.
   */
  async signInWithToken({
    server,
    token: typed,
  }: CodeTokenSignIn): Promise<CodeActionResult> {
    const token = typed.trim();
    if (!/^[\w.=-]{8,512}$/u.test(token)) {
      return { ok: false, message: 'That does not look like an access token.' };
    }
    const signIn = (this.tokenSignIns.get(server) ?? Promise.resolve()).then(
      () => this.takeToken(server, token),
    );
    const settled = signIn.catch(() => undefined);
    this.tokenSignIns.set(server, settled);
    try {
      return await signIn;
    } finally {
      if (this.tokenSignIns.get(server) === settled) {
        this.tokenSignIns.delete(server);
      }
    }
  }

  private async takeToken(
    server: string,
    token: string,
  ): Promise<CodeActionResult> {
    const held = await this.accounts.gitlabServers();
    if (!Array.isArray(held)) {
      return {
        ok: false,
        message: `Couldn’t check your sign-in to ${server}, so nothing was changed.`,
      };
    }
    switch (held.find(({ host }) => host === server)?.state) {
      case 'signed-in':
        return {
          ok: false,
          message: `You are already signed in to ${server}. Sign out of it first to use another token.`,
        };
      case 'unread':
        return {
          ok: false,
          message: `${server} did not answer, so your sign-in there was left as it is.`,
        };
      default:
        return maskWhile([token], 'gitlab-token', () =>
          this.handToken(server, token),
        );
    }
  }

  private async handToken(
    server: string,
    token: string,
  ): Promise<CodeActionResult> {
    const { code } = await this.tools.run(
      'glab',
      ['auth', 'login', '--hostname', server, '--stdin'],
      { stdin: `${token}\n` },
    );
    const servers = code === 0 ? await this.accounts.gitlabServers() : null;
    const state = Array.isArray(servers)
      ? servers.find(({ host }) => host === server)?.state
      : undefined;
    if (state === 'signed-in') {
      this.tellGitlab(server);
      return { ok: true, message: null };
    }
    if (state === 'signed-out') {
      await this.tools.run('glab', ['auth', 'logout', '--hostname', server]);
      return { ok: false, message: `${server} did not take this token.` };
    }
    return { ok: false, message: `Couldn’t check the token with ${server}.` };
  }

  private async signIn(run: SignInRun): Promise<void> {
    const { host, server } = run.session;
    const [tool, args]: [CodeToolName, string[]] =
      host === 'github'
        ? [
            'gh',
            [
              'auth',
              'login',
              '--hostname',
              server,
              '--web',
              '--skip-ssh-key',
              '--scopes',
              'workflow',
            ],
          ]
        : [
            'glab',
            [
              'auth',
              'login',
              '--hostname',
              server,
              '--device',
              // On a server nobody is asked whether git goes by it too.
              ...(environment.windowless ? GLAB_FOR_GIT : []),
            ],
          ];
    if (host === 'github') {
      run.activeBefore = await this.activeAccount();
      void this.followActiveAccount(run);
    }
    const result = await this.tools.run(tool, args, {
      timeoutMs: CODE_SIGN_IN_TIMEOUT_MS,
      signal: run.abort.signal,
      onOutput: (line) => this.absorb(run, line),
    });
    if (run.session.status !== 'waiting') {
      return;
    }
    if (result.timedOut) {
      this.end(run, 'timed-out', null);
      return;
    }
    if (result.code !== 0) {
      const needsToken =
        host === 'gitlab' &&
        run.session.code === null &&
        SERVER_GIVES_NO_CODE.test(run.output);
      run.session = { ...run.session, needsToken };
      this.end(run, 'failed', needsToken ? null : this.lastLine(run));
      return;
    }
    if (host === 'github') {
      const signedInAs = SIGNED_IN_AS.exec(run.output)?.groups?.login ?? null;
      const left = await this.restoreActiveAccount(run, signedInAs);
      this.github.forgetAccess();
      if (signedInAs !== null) {
        await this.github.prepare(signedInAs);
      }
      this.end(run, 'done', left);
      return;
    }
    this.tellGitlab(server);
    this.end(run, 'done', null);
  }

  private tellGitlab(server: string): void {
    for (const listener of this.gitlabListeners) {
      listener(server);
    }
  }

  /**
   * `gh auth login` makes the new account the active one everywhere, Terminal
   * and every running agent included, so the one before it is made active again
   * at once. One that GitHub is then known to refuse gives way to the new
   * account (user decision 2026-12-30): it would leave agents with no login.
   * Answers what to tell the user when `gh` would not switch back.
   */
  private async restoreActiveAccount(
    run: SignInRun,
    signedInAs: string | null,
  ): Promise<string | null> {
    const before =
      run.seenOnce !== null && run.seenOnce !== signedInAs
        ? run.seenOnce
        : run.activeBefore;
    if (before === null || before === signedInAs) {
      return null;
    }
    const now = await this.activeAccount();
    if (signedInAs !== null && now !== null && now !== signedInAs) {
      // Switched in Terminal since: that choice is newer than this sign-in.
      return null;
    }
    if (!(await this.makeActive(before))) {
      return `You are signed in, but gh in Terminal now works as ${signedInAs ?? 'the new account'}. To go back, run gh auth switch --user ${before} there.`;
    }
    if (
      signedInAs !== null &&
      (await this.accounts.activeIsRefused()) &&
      !(await this.makeActive(signedInAs))
    ) {
      return `You are signed in, but gh in Terminal still works as ${before}, which GitHub refuses. To use ${signedInAs}, run gh auth switch --user ${signedInAs} there.`;
    }
    return null;
  }

  /** Whether `gh` then works as `login`; tried twice. */
  private async makeActive(login: string): Promise<boolean> {
    return (await this.switchTo(login)) || this.switchTo(login);
  }

  /** Whether `gh` works as `login` after a switch, read back rather than taken from its word. */
  private async switchTo(login: string): Promise<boolean> {
    const { code, stderr } = await this.tools.run('gh', [
      'auth',
      'switch',
      '--hostname',
      GITHUB_HOST,
      '--user',
      login,
    ]);
    if (code !== 0) {
      this.logger.warn(
        `gh did not switch its account: ${lastProgressLine(stderr) ?? 'no reason given'}`,
      );
    }
    return (await this.activeAccount()) === login;
  }

  /**
   * Notices the user switching accounts in Terminal while the code waits. An
   * account counts once it is seen twice: one that stands for a single reading
   * may be this sign-in's own, a moment before `gh` exits.
   */
  private async followActiveAccount(run: SignInRun): Promise<void> {
    while (run.session.status === 'waiting') {
      await new Promise((resolve) => {
        setTimeout(resolve, ACTIVE_POLL_MS).unref();
      });
      const active = await this.activeAccount();
      if (run.session.status !== 'waiting' || active === null) {
        continue;
      }
      if (active === run.seenOnce) {
        run.activeBefore = active;
      }
      run.seenOnce = active === run.activeBefore ? null : active;
    }
  }

  /** Read from `gh`'s own settings, without asking GitHub. */
  private async activeAccount(): Promise<string | null> {
    const { code, stdout } = await this.tools.run('gh', [
      'config',
      'get',
      'user',
      '--host',
      GITHUB_HOST,
    ]);
    const login = stdout.trim();
    return code === 0 && login !== '' ? login : null;
  }

  private absorb(run: SignInRun, raw: string): void {
    const line = plainTerminalText(raw);
    run.output = `${run.output}${line}\n`.slice(-OUTPUT_KEPT_CHARS);
    run.session = {
      ...run.session,
      code: run.session.code ?? ONE_TIME_CODE.exec(line)?.groups?.code ?? null,
      url: run.session.url ?? firstUrlIn(line),
    };
  }

  private lastLine(run: SignInRun): string | null {
    const line = lastProgressLine(run.output, (text) =>
      ONE_TIME_CODE.test(text),
    );
    return line === null ? null : redactSecrets(line).slice(0, 240);
  }

  private end(
    run: SignInRun,
    status: Exclude<CodeSignInSession['status'], 'waiting'>,
    message: string | null,
  ): void {
    run.session = { ...run.session, status, message, code: null, url: null };
    setTimeout(() => {
      this.runs.delete(run.session.id);
    }, ENDED_KEPT_MS).unref();
  }

  private async withCode(run: SignInRun): Promise<CodeSignInSession> {
    const deadline = Date.now() + CODE_WAIT_MS;
    while (
      run.session.status === 'waiting' &&
      (run.session.code === null || run.session.url === null) &&
      Date.now() < deadline
    ) {
      await new Promise((resolve) => {
        setTimeout(resolve, CODE_POLL_MS);
      });
    }
    return run.session;
  }

  private mustFind(id: string): SignInRun {
    const run = this.runs.get(id);
    if (run === undefined) {
      throw new NotFoundException(
        'CODE_SIGN_IN_NOT_FOUND',
        `no sign-in: ${id}`,
      );
    }
    return run;
  }
}
