import type { HostCliOptions, HostCliRunner } from '../utils/host-cli';

interface Account {
  user: string;
  token: string;
  /** Ends in hours, and is renewed by spending the one before. */
  renews?: boolean;
}

/** `gh` of one computer, with the accounts it is signed in to. The last one signed in to is the one it works by. */
export class FakeGh {
  readonly accounts: Account[] = [];
  readonly calls: string[][] = [];
  setUpGit = 0;
  /** Tokens GitHub takes from nobody any more. */
  readonly revoked = new Set<string>();
  /** A `gh` before 2.106: it revokes nothing and knows no flag about it. */
  old = false;
  /** Not on this computer. */
  missing = false;
  /** Commands that fail, by their second word. */
  readonly broken = new Set<string>();
  /** Runs after a command did its work and before it answers. */
  after: (command: string) => Promise<void> = async () => undefined;
  /** Who types the one-time code on the page of GitHub, and what `gh` is given for it; null while nobody does. */
  typed: Account | null = null;
  /** The sign-ins by a code: the folder each was told to keep to, and whether it could reach the Keychain. */
  readonly apart: { folder: string | undefined; keychain: boolean }[] = [];
  private accountApart: Account | null = null;

  readonly run: HostCliRunner = async (args, stdin, options = {}) => {
    this.calls.push(args);
    if (this.missing) {
      return {
        code: null,
        stdout: '',
        stderr: '',
        spawnError: 'ENOENT',
      };
    }
    const command = args[0] === 'api' ? 'api' : (args[1] ?? args[0]!);
    const refused = { code: 1, stdout: '', stderr: '' };
    const unknown = args.find(
      (arg) =>
        ['--no-revoke', '--no-refresh', '--no-expiring'].includes(arg) ||
        (arg === '--json' && command === 'status'),
    );
    if (this.old && unknown !== undefined) {
      return { ...refused, stderr: `unknown flag: ${unknown}\n` };
    }
    if (this.broken.has(command)) {
      return refused;
    }
    if (options.env?.GH_CONFIG_DIR !== undefined) {
      return this.runApart(command, options);
    }
    const user = args.includes('--user')
      ? args[args.indexOf('--user') + 1]
      : this.active?.user;
    let stdout = '';
    const known = this.accounts.find((account) => account.user === user);
    switch (command) {
      case 'login':
        this.signIn(userOf(stdin ?? ''), stdin ?? '');
        break;
      case 'setup-git':
        this.setUpGit += 1;
        break;
      case 'logout':
        if (known === undefined) {
          return refused;
        }
        if (!this.old && !args.includes('--no-revoke')) {
          this.revoked.add(known.token);
        }
        this.accounts.splice(this.accounts.indexOf(known), 1);
        break;
      case 'token':
        if (known === undefined) {
          return refused;
        }
        stdout = known.token;
        break;
      case 'status':
        if (args.includes('--json')) {
          stdout = JSON.stringify({
            hosts: {
              'github.com': this.accounts.map((account) => ({
                login: account.user,
                active: account === this.active,
                refreshable: account.renews === true,
              })),
            },
          });
        } else if (known === undefined) {
          return refused;
        }
        break;
      case 'api': {
        const token = options.env?.GH_TOKEN ?? this.active?.token ?? '';
        if (this.revoked.has(token)) {
          return { ...refused, stderr: 'gh: Bad credentials (HTTP 401)\n' };
        }
        stdout = `${userOf(token)}\n`;
        break;
      }
    }
    await this.after(command);
    return { code: 0, stdout, stderr: '' };
  };

  private async runApart(
    command: string,
    { env, withoutKeychain, onOutput, signal }: HostCliOptions,
  ): ReturnType<HostCliRunner> {
    const ok = { code: 0, stdout: '', stderr: '' };
    switch (command) {
      case 'login': {
        this.apart.push({
          folder: env?.GH_CONFIG_DIR,
          keychain: withoutKeychain !== true,
        });
        onOutput?.('! One-time code (ABCD-1234) copied to clipboard');
        onOutput?.(
          'Open this URL to continue in your web browser: https://github.com/login/device',
        );
        const { typed } = this;
        if (typed === null && signal?.aborted === false) {
          await new Promise((resolve) => {
            signal.addEventListener('abort', resolve, { once: true });
          });
        }
        if (signal?.aborted === true || typed === null) {
          return { ...ok, code: 1 };
        }
        this.accountApart = typed;
        if (typed.renews === true) {
          onOutput?.('! Received an expiring refreshable token');
        }
        onOutput?.(`✓ Logged in as ${typed.user}`);
        return ok;
      }
      case 'token':
        return { ...ok, stdout: `${this.accountApart?.token ?? ''}\n` };
      default:
        this.revoked.add(this.accountApart!.token);
        this.accountApart = null;
        return ok;
    }
  }

  signIn(user: string, token: string, renews = false): void {
    const at = this.accounts.findIndex((account) => account.user === user);
    if (at !== -1) {
      this.accounts.splice(at, 1);
    }
    this.accounts.push({ user, token, ...(renews ? { renews } : {}) });
  }

  get active(): Account | undefined {
    return this.accounts.at(-1);
  }
}

/** `gho_<user>_<rest>`: a token tells GitHub whose it is. */
const userOf = (token: string): string => token.split('_')[1] ?? '';
