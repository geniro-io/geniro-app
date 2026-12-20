// @vitest-environment jsdom
import { act } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { type CliDetection, DEFAULT_SETTINGS } from '../../shared/contracts';
import { createPreloadStub } from '../__fixtures__/preload-stub';
import { mountRoots } from '../__tests__/mount-into-document';
import type { DaemonApis } from '../daemon-api';
import {
  RunMemberSettingsDialog,
  type RunMemberSettingsTarget,
} from './run-member-settings-dialog';

(
  globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('./who-chip', () => ({
  WhoChip: () => null,
}));

const openRoot = mountRoots();

const APIS = {
  capabilities: {
    getCapabilities: vi.fn(async () => ({
      agents: [],
      approvals: [],
      configDirs: [],
    })),
  },
  agents: null,
  teams: { setTeamRunMemberSettings: vi.fn() },
} as unknown as DaemonApis;

const WORK: RunMemberSettingsTarget = {
  id: 'lead',
  name: 'Lead',
  settings: {
    agent: 'claude',
    model: null,
    effort: null,
    configDir: '/private/var/profiles/work',
  },
  profileName: 'Work',
};

let detections: CliDetection[];

beforeEach(() => {
  detections = [];
  window.geniro = createPreloadStub({
    getSettings: () =>
      Promise.resolve({
        ...DEFAULT_SETTINGS,
        configProfiles: [
          {
            id: 'work',
            agent: 'claude',
            name: 'Work',
            dir: '/var/profiles/work',
            color: 'blue',
          },
        ],
      }),
    detectClis: () => Promise.resolve(detections),
  });
});

async function render(target: RunMemberSettingsTarget): Promise<void> {
  const { root } = openRoot();
  await act(async () => {
    root.render(
      <RunMemberSettingsDialog
        apis={APIS}
        runId="run-1"
        target={target}
        onClose={() => undefined}
        onChanged={() => undefined}
      />,
    );
  });
  await act(async () => {
    await Promise.resolve();
  });
}

function text(slot: string): string | null {
  return document.querySelector(`[data-slot="${slot}"]`)?.textContent ?? null;
}

describe('RunMemberSettingsDialog', () => {
  it('names a profile the run holds under its real path the way its card names it, with nothing changed', async () => {
    await render(WORK);

    expect(text('run-member-settings-profile')).toBe('Profile: Work');
    expect(text('run-member-settings-note')).toBe('Nothing changed yet.');
  });

  it('warns that a CLI not signed in on this Mac fails its next turn', async () => {
    detections = [
      { kind: 'claude', loggedIn: false } as unknown as CliDetection,
    ];
    await render(WORK);

    expect(text('run-member-settings-signed-out')).toContain(
      'is not signed in on this Mac',
    );
  });

  it('says nothing about signing in for a CLI that is signed in', async () => {
    detections = [
      { kind: 'claude', loggedIn: true } as unknown as CliDetection,
    ];
    await render(WORK);

    expect(text('run-member-settings-signed-out')).toBeNull();
  });
});
