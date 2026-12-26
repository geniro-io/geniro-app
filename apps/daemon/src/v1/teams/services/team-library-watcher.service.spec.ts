import { EventEmitter } from 'node:events';
import type * as NodeFs from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { Logger } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AgentLibraryEventBus } from '../../agent-library/services/agent-library-events.bus';
import { AgentLibraryStore } from '../../agent-library/services/agent-library-store.service';
import { member, teamOf } from '../__tests__/team-builders';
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
  let agentChanged: (name: string | null) => void;
  let close: () => void;
  let announced: string[];
  let announcedAgents: string[];

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'geniro-teams-watch-'));
    const events = new TeamLibraryEventBus();
    announced = [];
    events.allChanges().subscribe(({ slug }) => announced.push(slug));
    close = vi.fn();
    const agentEvents = new AgentLibraryEventBus();
    announcedAgents = [];
    agentEvents.allChanges().subscribe(({ id }) => announcedAgents.push(id));
    store = new TeamStoreService(
      { teamsDir: dir },
      undefined,
      events,
      new AgentLibraryStore({ agentsDir: `${dir}-agents` }, agentEvents),
    );
    const watch: DirectoryWatch = (watched, onChange) => {
      if (watched === store.agents.directory) {
        agentChanged = onChange;
      } else {
        changed = onChange;
      }
      return { close };
    };
    watcher = new TeamLibraryWatcher(store, watch);
    await watcher.onModuleInit();
  });

  afterEach(async () => {
    watcher.onModuleDestroy();
    await rm(dir, { recursive: true, force: true });
    await rm(`${dir}-agents`, { recursive: true, force: true });
  });

  it('announces a team file the folder reports, once for a burst of reports', async () => {
    await writeFile(join(dir, 'dropped.team.yaml'), YAML('Dropped'));
    changed('dropped.team.yaml');
    changed('dropped.team.yaml');
    changed(null);

    await vi.waitFor(() => expect(announced).toEqual(['dropped']));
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

  it('announces an agent file edited outside the app', async () => {
    const { uses } = await store.create(teamOf([member('lead')]), 'kept');
    announcedAgents.length = 0;
    const file = store.agents.pathOf(uses.lead!);
    await writeFile(file, `${await readFile(file, 'utf8')}role: Edited\n`);

    agentChanged(basename(file));

    await vi.waitFor(() => expect(announcedAgents).toEqual([uses.lead]));
  });

  it('closes the folder watch with the module', () => {
    watcher.onModuleDestroy();

    expect(close).toHaveBeenCalled();
  });

  it('logs a watch failure and stops watching instead of letting it through', async () => {
    const opened: (EventEmitter & { close: () => void })[] = [];
    fsWatch.watch.mockImplementation(() => {
      const emitter = Object.assign(new EventEmitter(), { close: vi.fn() });
      opened.push(emitter);
      return emitter;
    });
    const warn = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const failing = new TeamLibraryWatcher(store);
    await failing.onModuleInit();

    expect(() => opened[0]!.emit('error', new Error('EPERM'))).not.toThrow();

    expect(warn).toHaveBeenCalledWith(expect.stringContaining('EPERM'));
    failing.onModuleDestroy();
    for (const { close: closed } of opened) {
      expect(closed).toHaveBeenCalledTimes(1);
    }
    warn.mockRestore();
  });
});
