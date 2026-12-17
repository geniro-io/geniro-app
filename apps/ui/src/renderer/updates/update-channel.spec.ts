import { describe, expect, it } from 'vitest';

import type { UpdateState } from '../../shared/contracts';
import { updateChannelNote } from './update-channel';

function state(heldBeta: UpdateState['heldBeta']): UpdateState {
  return {
    channel: 'stable',
    heldBeta,
    phase: 'up-to-date',
    version: null,
    progress: null,
    message: null,
    failedPhase: null,
    currentVersion: '1.449.1-beta.2',
    canInstall: true,
    lastFailure: null,
    environment: { os: '', arch: '', installPath: null, logPath: '' },
  };
}

describe('updateChannelNote', () => {
  it('names the running version, its kind of build and the channel picked', () => {
    expect(updateChannelNote('stable', '1.448.6', state(null))).toBe(
      'This app: 1.448.6 (stable build) · Stable channel',
    );
    expect(updateChannelNote('beta', '1.448.6', state(null))).toBe(
      'This app: 1.448.6 (stable build) · Beta channel',
    );
    expect(updateChannelNote('beta', '1.449.0-beta.2', state(null))).toBe(
      'This app: 1.449.0-beta.2 (beta build) · Beta channel',
    );
  });

  it('says a beta on Stable stays until a stable release includes it', () => {
    expect(
      updateChannelNote(
        'stable',
        '1.449.1-beta.2',
        state({ latestStable: '1.449.0' }),
      ),
    ).toBe(
      'You are on 1.449.1-beta.2, newer than the latest stable (1.449.0). Geniro stays on it, gets no more betas, and moves to the next stable release that includes it.',
    );
  });

  it('draws no held sentence on Beta, where the app keeps taking betas', () => {
    expect(
      updateChannelNote(
        'beta',
        '1.449.1-beta.2',
        state({ latestStable: '1.449.0' }),
      ),
    ).toBe('This app: 1.449.1-beta.2 (beta build) · Beta channel');
  });

  it('draws nothing before the version is known', () => {
    expect(updateChannelNote('stable', null, null)).toBeNull();
  });
});
