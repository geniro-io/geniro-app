import { watch } from 'node:fs';

import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';

import { TEAM_SUFFIX } from '../utils/team-library-paths';
import type { TeamStoreService } from './team-store.service';

/** Longer than one save's write and rename, so they are read once, settled. */
const SETTLE_MS = 150;

export type DirectoryWatch = (
  dir: string,
  onChange: (name: string | null) => void,
  onError: (err: unknown) => void,
) => { close(): void };

const watchDirectory: DirectoryWatch = (dir, onChange, onError) => {
  const watcher = watch(dir, { persistent: false }, (_event, name) =>
    onChange(name === null ? null : String(name)),
  );
  watcher.on('error', onError);
  return watcher;
};

/** Tells the library about team files written or removed outside the app. */
@Injectable()
export class TeamLibraryWatcher implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(TeamLibraryWatcher.name);
  private watching?: { close(): void };
  private pending?: NodeJS.Timeout;

  constructor(
    private readonly store: TeamStoreService,
    private readonly watchDir: DirectoryWatch = watchDirectory,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      await this.store.noteLibraryFiles();
      this.watching = this.watchDir(
        this.store.directory,
        (name) => {
          if (name === null || name.endsWith(TEAM_SUFFIX)) {
            this.readSoon();
          }
        },
        (err) => {
          this.warnNotWatched(err);
          this.watching?.close();
          this.watching = undefined;
        },
      );
    } catch (err) {
      this.warnNotWatched(err);
    }
  }

  onModuleDestroy(): void {
    clearTimeout(this.pending);
    this.watching?.close();
  }

  private warnNotWatched(err: unknown): void {
    this.logger.warn(
      `the team library is not watched, so a file changed outside the app shows on the next read: ${String(err)}`,
    );
  }

  private readSoon(): void {
    clearTimeout(this.pending);
    this.pending = setTimeout(() => {
      void this.store.announceOutsideChanges().catch((err: unknown) => {
        this.logger.warn(`the team library could not be read: ${String(err)}`);
      });
    }, SETTLE_MS);
    this.pending.unref();
  }
}
