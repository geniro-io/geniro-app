import type { GhRunner } from '../adapters/github-login';

/** `gh` of one computer, with the accounts it is signed in to. The last one signed in to is the one it works by. */
export class FakeGh {
  readonly accounts: { user: string; token: string }[] = [];
  readonly calls: string[][] = [];
  setUpGit = 0;
  /** Tokens GitHub takes from nobody any more. */
  readonly revoked = new Set<string>();
  /** A `gh` before 2.106: it revokes nothing and knows no flag about it. */
  old = false;
  /** Commands that fail, by their second word. */
  readonly broken = new Set<string>();
  /** Runs after a command did its work and before it answers. */
  after: (command: string) => Promise<void> = async () => undefined;

  readonly run: GhRunner = async (args, stdin) => {
    this.calls.push(args);
    const command = args[1] ?? args[0]!;
    const user = args.includes('--user')
      ? args[args.indexOf('--user') + 1]
      : this.active?.user;
    const refused = { code: 1, stdout: '', stderr: '' };
    if (this.broken.has(command)) {
      return refused;
    }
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
        if (this.old && args.includes('--no-revoke')) {
          return { ...refused, stderr: 'unknown flag: --no-revoke\n' };
        }
        if (known === undefined) {
          return refused;
        }
        if (!this.old && !args.includes('--no-revoke')) {
          this.revoked.add(known.token);
        }
        this.accounts.splice(this.accounts.indexOf(known), 1);
        break;
      case 'token':
      case 'status':
        if (known === undefined) {
          return refused;
        }
        stdout = known.token;
        break;
      case '--hostname':
        stdout = `${this.active?.user}\n`;
        break;
    }
    await this.after(command);
    return { code: 0, stdout, stderr: '' };
  };

  signIn(user: string, token: string): void {
    const at = this.accounts.findIndex((account) => account.user === user);
    if (at !== -1) {
      this.accounts.splice(at, 1);
    }
    this.accounts.push({ user, token });
  }

  get active(): { user: string; token: string } | undefined {
    return this.accounts.at(-1);
  }
}

/** `gho_<user>_<rest>`: a token tells GitHub whose it is. */
const userOf = (token: string): string => token.split('_')[1] ?? '';
