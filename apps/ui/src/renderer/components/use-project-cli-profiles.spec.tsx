// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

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
}: {
  teams: Parameters<typeof useProjectCliProfiles>[0];
  projectId: string | null;
}): null {
  seen = useProjectCliProfiles(teams, projectId);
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
  act(() => {
    root?.unmount();
  });
  root = null;
  seen = null;
});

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
    root = createRoot(document.createElement('div'));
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
});
