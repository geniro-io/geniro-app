import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { z } from 'zod';

import type { ServerUpdate } from '../shared/server-update';
import { isNewerVersion } from '../shared/version';

/** TWIN: what `scripts/server/update.sh` takes. */
const VERSION = /^\d+\.\d+\.\d+(?:-beta\.\d+)?$/;
const TAKEN_WITHIN_MS = 10_000;
/** Longer than `TimeoutStartSec` of `geniro-update.service`: whatever ran is over. */
const ENDED_AFTER_MS = 25 * 60_000;

/** TWIN: `say` in `scripts/server/update.sh`. */
const lastSchema = z.object({
  version: z.string(),
  state: z.enum(['running', 'done', 'failed']),
  problem: z.string(),
  at: z.iso.datetime(),
});

export interface ServerUpdatesDeps {
  version: string;
  /** Where the root service that updates Geniro is asked and answers. */
  dir: string;
  isBusy: () => Promise<boolean>;
  now?: () => number;
  wait?: (ms: number) => Promise<void>;
}

/**
 * Has the root service `geniro-update` bring in a version. This process has no
 * right to change its own program, so all it can say to that service is which
 * version, and the service judges it again.
 */
export class ServerUpdates {
  private readonly now: () => number;
  private readonly wait: (ms: number) => Promise<void>;

  constructor(private readonly deps: ServerUpdatesDeps) {
    this.now = deps.now ?? Date.now;
    this.wait =
      deps.wait ??
      ((ms) =>
        new Promise((done) => {
          setTimeout(done, ms);
        }));
  }

  /** `atOnce` cuts off an agent at work; `again` tries a version that failed before. */
  async follow(
    wanted: string,
    { atOnce, again }: { atOnce: boolean; again: boolean },
  ): Promise<ServerUpdate> {
    if (!VERSION.test(wanted)) {
      throw new Error(`Not a version of Geniro: ${wanted}`);
    }
    if (!isNewerVersion(wanted, this.deps.version)) {
      return { state: 'current', problem: null };
    }
    const last = this.last();
    if (
      last?.state === 'running' &&
      this.now() - Date.parse(last.at) < ENDED_AFTER_MS
    ) {
      return { state: 'running', problem: null };
    }
    if (last?.version === wanted && last.state !== 'done' && !again) {
      return {
        state: 'failed',
        problem: last.problem || 'It was cut off before its end.',
      };
    }
    if (!atOnce && (await this.deps.isBusy())) {
      return { state: 'busy', problem: null };
    }
    return (await this.handOver(wanted))
      ? { state: 'running', problem: null }
      : { state: 'off', problem: null };
  }

  private last(): z.infer<typeof lastSchema> | null {
    try {
      return lastSchema.parse(
        JSON.parse(readFileSync(join(this.deps.dir, 'update.json'), 'utf8')),
      );
    } catch {
      return null;
    }
  }

  /** False when nobody took it: the service is turned off, or was never installed. */
  private async handOver(version: string): Promise<boolean> {
    const asked = join(this.deps.dir, 'ask', 'version');
    try {
      writeFileSync(asked, version, { mode: 0o600 });
    } catch {
      return false;
    }
    const until = this.now() + TAKEN_WITHIN_MS;
    while (this.now() < until) {
      if (!existsSync(asked)) {
        return true;
      }
      await this.wait(200);
    }
    rmSync(asked, { force: true });
    return false;
  }
}
