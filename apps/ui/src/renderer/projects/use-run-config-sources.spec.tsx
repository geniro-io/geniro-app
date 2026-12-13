// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createPreloadStub } from '../__fixtures__/preload-stub';
import type { DaemonApis } from '../daemon-api';
import { announceTeamsChanged } from '../teams/team-write-signals';
import { CapabilitiesContext } from '../use-capabilities';
import {
  type RunConfigSources,
  useRunConfigSources,
} from './use-run-config-sources';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement;
let sources: RunConfigSources;
const listTeams = vi.fn();
const apis = { teams: { listTeams } } as unknown as DaemonApis;

function Probe(): null {
  sources = useRunConfigSources(apis);
  return null;
}

beforeEach(async () => {
  window.geniro = createPreloadStub();
  listTeams.mockReset();
  listTeams.mockResolvedValue([]);
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root?.render(
      <CapabilitiesContext.Provider
        value={{ capabilities: null, loading: false }}>
        <Probe />
      </CapabilitiesContext.Provider>,
    );
  });
});

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  container.remove();
});

const team = { slug: 'crew', name: 'Crew', memberCount: 3 };

describe('useRunConfigSources teams', () => {
  it('reads the library again when this window writes a team', async () => {
    expect(sources.teams).toEqual([]);
    listTeams.mockResolvedValue([team]);

    await act(async () => announceTeamsChanged());

    expect(sources.teams).toEqual([team]);
  });

  it('reads the library again when the window gets focus', async () => {
    listTeams.mockResolvedValue([team]);

    await act(async () => {
      window.dispatchEvent(new Event('focus'));
    });

    expect(sources.teams).toEqual([team]);
  });

  it('keeps the library it read when a later read fails', async () => {
    listTeams.mockResolvedValue([team]);
    await act(async () => announceTeamsChanged());

    listTeams.mockRejectedValue(new Error('connection lost'));
    await act(async () => announceTeamsChanged());

    expect(sources.teams).toEqual([team]);
  });

  it('stops reading once unmounted', async () => {
    await act(async () => root?.unmount());
    root = null;
    const calls = listTeams.mock.calls.length;

    announceTeamsChanged();
    window.dispatchEvent(new Event('focus'));

    expect(listTeams.mock.calls.length).toBe(calls);
  });
});
