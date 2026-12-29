import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import type { GitIdentity } from '../../shared/machines';
import { READ_CONFIG } from '../git-safe-config';
import { neutralEnv } from '../probe-env';

const execFileAsync = promisify(execFile);
const TIMEOUT_MS = 10_000;
const LOOK_AGAIN_MS = 60_000;

/** The name and email git signs commits with on this Mac, for the machines that have none. */
export class OwnGitIdentity {
  private known: GitIdentity | null = null;
  private timer: NodeJS.Timeout | null = null;

  constructor(
    /** Whether anybody needs it now. */
    private readonly wanted: () => boolean,
    private readonly found: () => void,
    private readonly read: () => Promise<GitIdentity | null> = readGitIdentity,
  ) {}

  /** Looks until there is one: the user may set it after a machine asked for it. */
  start(): void {
    void this.look();
    this.timer = setInterval(() => void this.look(), LOOK_AGAIN_MS);
    this.timer.unref();
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  current(): GitIdentity | null {
    if (this.known === null && this.timer !== null) {
      void this.look();
    }
    return this.known;
  }

  private async look(): Promise<void> {
    if (this.known !== null || !this.wanted()) {
      return;
    }
    const identity = await this.read();
    if (identity !== null && this.known === null) {
      this.known = identity;
      this.found();
    }
  }
}

async function readGitIdentity(): Promise<GitIdentity | null> {
  const [name, email] = await Promise.all(
    ['name', 'email'].map((key) =>
      execFileAsync(
        'git',
        [...READ_CONFIG, 'config', '--global', '--get', `user.${key}`],
        { env: neutralEnv(), timeout: TIMEOUT_MS },
      ).then(
        ({ stdout }) => stdout.trim(),
        () => '',
      ),
    ),
  );
  return name && email ? { name, email } : null;
}
