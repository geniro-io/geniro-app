// @vitest-environment jsdom
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { mountRoots } from '../__tests__/mount-into-document';
import type { DaemonClient, ProjectsChangedEvent } from '../daemon-client';
import { announceOverlaySaved } from '../teams/team-write-signals';
import type { McpProjectProfiles } from './mcp-migration-groups';
import { useProjectCliProfiles } from './use-project-cli-profiles';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let seen: McpProjectProfiles | null = null;

function Probe({
  teams,
  projectId,
  client = null,
}: {
  teams: Parameters<typeof useProjectCliProfiles>[0];
  projectId: string | null;
  client?: Pick<DaemonClient, 'onProjectsChanged'> | null;
}): null {
  seen = useProjectCliProfiles(teams, projectId, client);
  return null;
}

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });
}

afterEach(() => {
  seen = null;
});

const openRoot = mountRoots();

describe('useProjectCliProfiles', () => {
  it('reads a project’s profiles, drops them on another project until its own read lands, and reads again when its overlay is saved', async () => {
    const listProjectCliProfiles = vi
      .fn()
      .mockResolvedValueOnce({ folder: '/w/a', profiles: [] })
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValueOnce({ folder: '/w/a', profiles: [] })
      .mockResolvedValue({
        folder: '/w/a',
        profiles: [{ agentKind: 'claude', dir: '/u/.claude-a' }],
      });
    const teams = { listProjectCliProfiles };
    root = openRoot(document.createElement('div')).root;
    await act(async () => {
      root?.render(<Probe teams={teams} projectId="p-a" />);
    });
    await settle();
    expect(seen).toEqual({ projectId: 'p-a', folder: '/w/a', profiles: [] });

    await act(async () => {
      root?.render(<Probe teams={teams} projectId="p-b" />);
    });
    expect(seen).toBeNull();

    await act(async () => {
      root?.render(<Probe teams={teams} projectId="p-a" />);
    });
    await settle();
    expect(seen?.profiles).toEqual([]);
    await act(async () => {
      announceOverlaySaved('dev-team', 'p-a');
    });
    await settle();

    expect(seen?.profiles).toEqual([
      { agentKind: 'claude', dir: '/u/.claude-a' },
    ]);
  });

  it('reads again when the project itself changes, not for another project or a text-only edit', async () => {
    const listProjectCliProfiles = vi
      .fn()
      .mockResolvedValueOnce({
        folder: '/w/a',
        profiles: [{ agentKind: 'claude', dir: null }],
      })
      .mockResolvedValue({
        folder: '/w/a',
        profiles: [{ agentKind: 'codex', dir: null }],
      });
    let fire: ((event: ProjectsChangedEvent) => void) | null = null;
    const client = {
      onProjectsChanged: (listener: (event: ProjectsChangedEvent) => void) => {
        fire = listener;
        return () => undefined;
      },
    };
    root = openRoot(document.createElement('div')).root;
    await act(async () => {
      root?.render(
        <Probe
          teams={{ listProjectCliProfiles }}
          projectId="p-a"
          client={client}
        />,
      );
    });
    await settle();
    expect(listProjectCliProfiles).toHaveBeenCalledTimes(1);

    await act(async () => {
      fire?.({ projectId: 'p-b', textsOnly: false });
      fire?.({ projectId: 'p-a', textsOnly: true });
    });
    await settle();
    expect(listProjectCliProfiles).toHaveBeenCalledTimes(1);

    await act(async () => {
      fire?.({ projectId: 'p-a', textsOnly: false });
    });
    await settle();
    expect(seen?.profiles).toEqual([{ agentKind: 'codex', dir: null }]);
  });
});
