import { EventEmitter } from 'node:events';
import type * as NodeFs from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TeamLibraryEventBus } from './team-library-events.bus';
import {
  type DirectoryWatch,
  TeamLibraryWatcher,
} from './team-library-watcher.service';
import { TeamStoreService } from './team-store.service';

const fsWatch = vi.hoisted(() => ({ watch: vi.fn() }));
vi.mock('node:fs', async (importOriginal) => ({
  ...(await importOriginal<typeof NodeFs>()),
  watch: fsWatch.watch,
}));

const YAML = (name: string): string =>
  `name: ${name}\nmembers:\n  - id: solo\n    name: solo\n    agent: claude\ntriggers:\n  - kind: first-message\n    member: solo\n`;

describe('TeamLibraryWatcher', () => {
  let dir: string;
  let store: TeamStoreService;
  let watcher: TeamLibraryWatcher;
  let changed: (name: string | null) => void;
  let close: () => void;
  let announced: string[];

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-teams-watch-'));
    const events = new TeamLibraryEventBus();
    announced = [];
    events.allChanges().subscribe(({ slug }) => announced.push(slug));
    close = vi.fn();
    const watch: DirectoryWatch = (_dir, onChange) => {
      changed = onChange;
      return { close };
    };
    store = new TeamStoreService({ teamsDir: dir }, undefined, events);
    watcher = new TeamLibraryWatcher(store, watch);
    await watcher.onModuleInit();
  });

  afterEach(async () => {
    watcher.onModuleDestroy();
    await rm(dir, { recursive: true, force: true });
  });

  it('announces a team file the folder reports, once for a burst of reports', async () => {
    await writeFile(join(dir, 'dropped.team.yaml'), YAML('Dropped'));
    changed('dropped.team.yaml');
    changed('dropped.team.yaml');
    changed(null);

    await vi.waitFor(() => expect(announced).toEqual(['dropped']), {
      timeout: 5_000,
    });
  });

  it('does not read the library for a report about another file', async () => {
    vi.useFakeTimers();
    try {
      const read = vi.spyOn(store, 'announceOutsideChanges');
      changed('notes.txt');
      changed('.backups');
      await vi.advanceTimersByTimeAsync(5_000);

      expect(read).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('closes the folder watch with the module', () => {
    watcher.onModuleDestroy();

    expect(close).toHaveBeenCalled();
  });

  it('logs a watch failure and stops watching instead of letting it through', async () => {
    const native = Object.assign(new EventEmitter(), { close: vi.fn() });
    fsWatch.watch.mockReturnValue(native);
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const failing = new TeamLibraryWatcher(store);
    await failing.onModuleInit();

    expect(() => native.emit('error', new Error('EPERM'))).not.toThrow();

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('EPERM'));
    expect(native.close).toHaveBeenCalledTimes(1);
    failing.onModuleDestroy();
    expect(native.close).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});
