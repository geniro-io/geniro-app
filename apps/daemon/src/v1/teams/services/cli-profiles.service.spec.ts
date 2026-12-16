import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { EntityManager } from '@mikro-orm/sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { AgentAdapterRegistry } from '../../agents/services/agent-adapter.registry';
import { ResourceCardService } from '../../agents/services/resource-card.service';
import type { ProjectDao } from '../../projects/dao/project.dao';
import type { AgentKind } from '../../runs/runs.types';
import type { TaskDao } from '../../tasks/dao/task.dao';
import { configDirToken } from '../utils/config-dir-redaction';
import { CliProfilesService } from './cli-profiles.service';

const NAMES: Record<AgentKind, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  'cursor-agent': 'Cursor',
  grok: 'Grok',
};

interface Recorded {
  agentKind: AgentKind | null;
  configDir: string | null;
}

describe('CliProfilesService', () => {
  let home: string;
  const dirOf = (name: string): string => join(home, name);

  beforeEach(() => {
    home = mkdtempSync(join(tmpdir(), 'cli-profiles-'));
    for (const name of ['manifest', 'work', 'project', 'card', 'stranger']) {
      mkdirSync(dirOf(name));
    }
    vi.stubEnv('HOME', home);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(home, { recursive: true, force: true });
  });

  function build({
    projects = [],
    tasks = [],
    unsupported = null,
  }: {
    projects?: (Recorded & { id: string })[];
    tasks?: (Recorded & { projectId: string })[];
    unsupported?: string | null;
  } = {}): CliProfilesService {
    const em = { fork: () => em } as unknown as EntityManager;
    const resources = new ResourceCardService();
    resources.useConfigProfiles(() => [
      { name: 'Manifest', configDir: dirOf('manifest'), agentKind: 'codex' },
      { name: 'Work', configDir: dirOf('work'), agentKind: 'claude' },
    ]);
    return new CliProfilesService(
      em,
      resources,
      { listAll: async () => projects } as unknown as ProjectDao,
      { listBoardFacts: async () => tasks } as unknown as TaskDao,
      {
        for: (kind: AgentKind) => ({
          getConfig: () => ({
            identity: { displayName: NAMES[kind] },
            configDir: { unavailableReason: unsupported },
          }),
        }),
      } as unknown as AgentAdapterRegistry,
    );
  }

  it('lists the named profiles first, then those a project or a card runs on, each once', async () => {
    const profiles = build({
      projects: [
        { id: 'p1', agentKind: 'codex', configDir: dirOf('project') },
        { id: 'p2', agentKind: 'codex', configDir: `${dirOf('manifest')}/` },
      ],
      tasks: [
        { projectId: 'p1', agentKind: null, configDir: dirOf('card') },
        { projectId: 'gone', agentKind: null, configDir: dirOf('stranger') },
      ],
    });

    expect(await profiles.list()).toEqual([
      { agentKind: 'codex', configDir: dirOf('manifest'), name: 'Manifest' },
      { agentKind: 'claude', configDir: dirOf('work'), name: 'Work' },
      { agentKind: 'codex', configDir: dirOf('project'), name: 'project' },
      { agentKind: 'codex', configDir: dirOf('card'), name: 'card' },
    ]);
  });

  it('finds a profile by its token, its folder and its folder under the home', async () => {
    const profiles = build();
    const found = {
      ok: true,
      profile: {
        agentKind: 'codex',
        configDir: dirOf('manifest'),
        name: 'Manifest',
      },
    };

    for (const value of [
      configDirToken(dirOf('manifest')),
      dirOf('manifest'),
      `${dirOf('manifest')}/`,
      '~/manifest',
    ]) {
      expect(await profiles.find('codex', value)).toEqual(found);
    }
  });

  it.each([
    ['a folder nobody named', () => dirOf('stranger')],
    [
      'a path that leads out of a known one',
      () => `${dirOf('manifest')}/../stranger`,
    ],
    ['a token of no known folder', () => '<set:00000000>'],
  ])('refuses %s', async (_name, value) => {
    expect(await build().find('codex', value())).toMatchObject({
      ok: false,
      code: 'CONFIG_DIR_UNKNOWN',
    });
  });

  it("refuses another CLI's profile, naming both", async () => {
    const answer = await build().find('codex', dirOf('work'));

    expect(answer).toEqual({
      ok: false,
      code: 'CONFIG_DIR_OTHER_CLI',
      message:
        'the profile "Work" belongs to Claude Code, and this agent runs Codex',
    });
  });

  it('refuses a known profile whose folder is gone, and one its CLI cannot run on', async () => {
    rmSync(dirOf('manifest'), { recursive: true });

    expect(await build().find('codex', dirOf('manifest'))).toMatchObject({
      ok: false,
      code: 'CONFIG_DIR_UNUSABLE',
    });
    expect(
      await build({ unsupported: 'it has none' }).find('claude', dirOf('work')),
    ).toEqual({
      ok: false,
      code: 'CONFIG_DIR_UNSUPPORTED',
      message: 'it has none',
    });
  });
});
