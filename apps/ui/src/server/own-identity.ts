import type { DaemonHandle } from '../shared/contracts';

/**
 * The permanent id of the Geniro behind this gateway, known for one launch of
 * its daemon only: a daemon started again may stand on other data, and the id
 * of the one before must never vouch for it.
 */
export class OwnIdentity {
  private known: { token: string; geniroId: string } | null = null;
  private reading: string | null = null;

  constructor(
    private readonly handle: () => DaemonHandle | null,
    private readonly read: (handle: DaemonHandle) => Promise<string>,
  ) {}

  /** Null until the daemon that runs now has said its own. */
  current(): string | null {
    const token = this.handle()?.token;
    return token !== undefined && token === this.known?.token
      ? this.known.geniroId
      : null;
  }

  /** Asks the running daemon; false when it is not the one running any more by the time it answers. */
  async learn(): Promise<boolean> {
    const handle = this.handle();
    if (handle === null || this.reading === handle.token) {
      return false;
    }
    this.reading = handle.token;
    try {
      const geniroId = await this.read(handle);
      if (this.handle()?.token !== handle.token) {
        return false;
      }
      this.known = { token: handle.token, geniroId };
      return true;
    } finally {
      this.reading = null;
    }
  }
}
