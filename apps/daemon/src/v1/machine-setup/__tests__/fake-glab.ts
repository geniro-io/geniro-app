import type { HostCliRunner } from '../utils/host-cli';

interface Token {
  id: number;
  token: string;
  user: string;
  name: string;
  scopes: unknown;
  until: string | null;
}

/** GitLab servers as far as their API goes, shared by the Mac and every machine of a test. */
export class FakeGitlab {
  readonly tokens: Token[] = [];
  /** Sessions ended by `/oauth/revoke`. */
  readonly endedSessions: string[] = [];
  /** Hosts that answer nobody. */
  readonly silent = new Set<string>();
  /** What a host says to a token being made, instead of making it. */
  readonly refuses = new Map<string, { status: number; body: string }>();
  /** Tokens nobody takes any more, by their text. */
  readonly refused = new Set<string>();
  /** The longest a token of this GitLab may live, in days. */
  maxDays = 365;
  readonly asked: { method: string; path: string; body: unknown }[] = [];
  /** What a token with another life than asked for is given by the server. */
  now = Date.now;

  answer(
    host: string,
    by: { token: string; user: string },
    method: string,
    path: string,
    body: unknown,
  ): { status: number; body: string } {
    this.asked.push({ method, path, body });
    if (this.refused.has(by.token)) {
      return { status: 401, body: '{"message":"401 Unauthorized"}' };
    }
    if (method === 'POST' && path === 'user/personal_access_tokens') {
      const refusal = this.refuses.get(host);
      if (refusal !== undefined) {
        return refusal;
      }
      const asked = body as {
        name: string;
        granular_scopes: unknown;
        expires_at?: string;
      };
      const last = this.now() + this.maxDays * 86_400_000;
      if (
        asked.expires_at !== undefined &&
        Date.parse(asked.expires_at) > last
      ) {
        return {
          status: 400,
          body: '{"message":"Expiration date must be before the maximum"}',
        };
      }
      const id = this.tokens.length + 1;
      const made: Token = {
        id,
        token: `glpat-${by.user}-made-${id}`,
        user: by.user,
        name: asked.name,
        scopes: asked.granular_scopes,
        until: asked.expires_at ?? new Date(last).toISOString().slice(0, 10),
      };
      this.tokens.push(made);
      return {
        status: 201,
        body: JSON.stringify({
          id,
          name: made.name,
          token: made.token,
          expires_at: made.until,
        }),
      };
    }
    const number = /^personal_access_tokens\/(\d+)$/u.exec(path)?.[1];
    if (method === 'DELETE' && number !== undefined) {
      const at = this.tokens.findIndex(
        ({ id, user }) => id === Number(number) && user === by.user,
      );
      if (at === -1) {
        return { status: 404, body: '{"message":"404 Not Found"}' };
      }
      this.refused.add(this.tokens[at]!.token);
      this.tokens.splice(at, 1);
      return { status: 204, body: '' };
    }
    if (path === `https://${host}/oauth/revoke`) {
      this.endedSessions.push((body as { token: string }).token);
      return { status: 200, body: '{}' };
    }
    return { status: 404, body: '' };
  }

  /** Whose a token is, or null for one it does not take. */
  userOf(token: string): string | null {
    return this.refused.has(token) ? null : (token.split('-')[1] ?? null);
  }
}

interface Login {
  token: string;
  /** Signed in by a browser or a code, so its tokens are spent by the renewal. */
  renews: boolean;
}

/** `glab` of one computer. */
export class FakeGlab {
  readonly logins = new Map<string, Login>();
  readonly calls: string[][] = [];
  /** Commands that fail, by their first two words. */
  readonly broken = new Set<string>();
  /** A host `auth login` breaks off for, with what was there before left. */
  breaksFor: string | null = null;
  /** What `auth status` waits for. */
  statusAfter: Promise<void> | null = null;
  /** Everything it was given by stdin. */
  readonly given: string[] = [];
  setUpGit = 0;

  constructor(private readonly gitlab: FakeGitlab) {}

  readonly run: HostCliRunner = async (args, stdin, { env } = {}) => {
    this.calls.push(args);
    const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
    const command = args[0] === 'api' ? 'api' : args.slice(0, 2).join(' ');
    if (this.broken.has(command)) {
      return { code: 1, stdout: '', stderr: 'it broke' };
    }
    const after = (flag: string): string => args[args.indexOf(flag) + 1]!;
    switch (command) {
      case 'auth status':
        await this.statusAfter;
        return ok(
          JSON.stringify({
            hosts: [
              // The one `glab` names whoever is signed in.
              ...(this.logins.has('gitlab.com')
                ? []
                : [
                    {
                      host: 'gitlab.com',
                      state: 'failed',
                      token_source: 'none',
                    },
                  ]),
              ...[...this.logins].map(([host, login]) =>
                this.rowOf(host, login),
              ),
            ],
          }),
        );
      case 'config get': {
        const login = this.logins.get(after('--host'));
        return ok(
          args[2] === 'token' && login !== undefined ? `${login.token}\n` : '',
        );
      }
      case 'auth login':
        this.given.push(stdin!);
        if (this.breaksFor === after('--hostname')) {
          return { code: 1, stdout: '', stderr: 'it broke' };
        }
        this.logins.set(after('--hostname'), {
          token: stdin!.trim(),
          renews: false,
        });
        this.setUpGit += args.includes('--setup-git-credential-helper') ? 1 : 0;
        return ok();
      case 'auth logout':
        this.logins.delete(after('--hostname'));
        return ok();
      default: {
        const host = env!.GITLAB_HOST!;
        const login = this.logins.get(host);
        if (login === undefined || this.gitlab.silent.has(host)) {
          return { code: 1, stdout: '', stderr: 'no such host' };
        }
        const { status, body } = this.gitlab.answer(
          host,
          { token: login.token, user: login.token.split('-')[1]! },
          after('--method'),
          args.at(-1)!,
          stdin === undefined ? null : JSON.parse(stdin),
        );
        return {
          code: status < 300 ? 0 : 1,
          stdout: `HTTP/2.0 ${status} x\r\nContent-Type: application/json\r\n\r\n${body}`,
          stderr: '',
        };
      }
    }
  };

  private rowOf(host: string, { token }: Login): object {
    const user = this.gitlab.userOf(token);
    const row = { host, token_source: 'config' };
    if (this.gitlab.silent.has(host)) {
      return { ...row, state: 'failed', error: 'dial tcp: i/o timeout' };
    }
    return user === null
      ? { ...row, state: 'failed', error: '401 Unauthorized' }
      : { ...row, state: 'success', user };
  }
}
