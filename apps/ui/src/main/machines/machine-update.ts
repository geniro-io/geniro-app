import { serverInstallCommand } from '../../shared/machines';
import { isNewerVersion } from '../../shared/version';
import { readUpdate } from './machine-answers';
import { type MachineWay, NoAnswerError } from './machine-way';

/** A download, an installation and a restart; then it runs the new one or the one before. */
const LONGEST_MS = 20 * 60_000;
const NEXT_LOOK_MS = 15_000;
/** How soon a server whose agents work is asked again. */
const BUSY_RETRY_MS = 5 * 60_000;

/** Why the machine stays on its version, and the command that installs this one. */
export interface MachineUpdateFailure {
  problem: string;
  fix: string | null;
}

export interface MachineUpdateDeps {
  way: MachineWay;
  appVersion: string;
  signal: AbortSignal;
  changed: () => void;
  log: (message: string) => void;
  now: () => number;
}

/**
 * Has one machine follow the version of this app. The machine brings the new
 * version in itself; this end asks for it while it is behind, and remembers
 * nothing: what came of a version is the machine's word.
 */
export class MachineUpdate {
  private since: number | null = null;
  private failure: MachineUpdateFailure | null = null;
  private asking = false;
  private nextAskAt = 0;

  constructor(private readonly deps: MachineUpdateDeps) {}

  isRunning(): boolean {
    return this.since !== null && this.deps.now() - this.since < LONGEST_MS;
  }

  failed(): MachineUpdateFailure | null {
    return this.failure;
  }

  /** The machine said its version; `atOnce` when nothing works with it until it is updated. */
  follow(version: string, { atOnce }: { atOnce: boolean }): void {
    const { appVersion, now } = this.deps;
    const install = serverInstallCommand(appVersion);
    if (install === null || !isNewerVersion(appVersion, version)) {
      this.nextAskAt = 0;
      this.set(null, null);
      return;
    }
    if (this.asking || now() < this.nextAskAt) {
      return;
    }
    this.asking = true;
    void this.ask(install, atOnce).finally(() => {
      this.asking = false;
    });
  }

  private async ask(install: string, atOnce: boolean): Promise<void> {
    const { way, appVersion, signal, now, log } = this.deps;
    try {
      const { state, problem } = readUpdate(
        await way.run(
          `geniro update ${appVersion} --json${atOnce ? ' --at-once' : ''}`,
          { signal },
        ),
      );
      switch (state) {
        case 'running':
          this.nextAskAt = now() + NEXT_LOOK_MS;
          this.set(this.since ?? now(), null);
          return;
        case 'busy':
          this.nextAskAt = now() + BUSY_RETRY_MS;
          this.set(null, null);
          return;
        case 'failed': {
          const { message, fix } = way.asks(
            `Geniro there was not updated to ${appVersion}: ${problem ?? 'it did not say why.'}`,
            install,
          );
          this.nextAskAt = Infinity;
          this.set(null, { problem: message, fix });
          return;
        }
        case 'current':
        case 'off':
          this.nextAskAt = Infinity;
          this.set(null, null);
      }
    } catch (error) {
      if (signal.aborted) {
        return;
      }
      // It restarts now, the line broke, or its Geniro is from before it could update itself.
      this.nextAskAt =
        now() +
        (this.isRunning() || error instanceof NoAnswerError
          ? NEXT_LOOK_MS
          : BUSY_RETRY_MS);
      log(
        `it was not asked to update: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  private set(
    since: number | null,
    failure: MachineUpdateFailure | null,
  ): void {
    const before = JSON.stringify([this.since === null, this.failure]);
    this.since = since;
    this.failure = failure;
    if (JSON.stringify([since === null, failure]) !== before) {
      this.deps.changed();
    }
  }
}
