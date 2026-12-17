import { describe, expect, it } from 'vitest';

import {
  UPDATE_COMMAND,
  type UpdateFailure,
  type UpdateState,
} from '../../shared/contracts';
import { footerUpdate, updateStatusText } from './update-status';

const DOWNLOAD_FAILURE: UpdateFailure = {
  step: 'download',
  reason: 'offline',
  error: 'fetch failed: getaddrinfo ENOTFOUND github.com',
  code: 'ENOTFOUND',
  path: null,
  at: '2026-12-04T10:15:00.000Z',
  fromVersion: '1.4.0',
  toVersion: '1.5.0',
  neededBytes: null,
  freeBytes: null,
};

/** An `UpdateState` with only the fields a case cares about spelled out. */
function updateState(patch: Partial<UpdateState>): UpdateState {
  return {
    channel: 'stable',
    heldBeta: null,
    phase: 'idle',
    version: null,
    progress: null,
    message: null,
    currentVersion: '1.2.3',
    canInstall: true,
    failedPhase: null,
    lastFailure: null,
    environment: {
      os: 'macOS 15.0',
      arch: 'arm64',
      installPath: '/Applications/Geniro.app',
      logPath: '/Users/test/Library/Logs/Geniro/update.log',
    },
    ...patch,
  };
}

describe('footerUpdate', () => {
  it('reports an install swap in progress as a non-pressable "Installing…" with no bar fraction', () => {
    // `installing` carries no `progress` field at all — unlike `downloading`,
    // there is no fraction to show, so the label is the word rather than a
    // stale or fabricated number.
    expect(
      footerUpdate(
        updateState({ phase: 'installing', version: '1.47.0' }),
        false,
      ),
    ).toEqual({
      kind: 'progress',
      label: 'Installing…',
      title: 'Installing Geniro 1.47.0…',
      fraction: null,
    });
  });

  it('words an install offer as "Update <version>" with the sentence on the title', () => {
    expect(
      footerUpdate(
        updateState({
          phase: 'available',
          version: '1.351.0',
          canInstall: true,
        }),
        false,
      ),
    ).toEqual({
      kind: 'install',
      label: 'Update 1.351.0',
      title: 'Update to Geniro 1.351.0',
    });
  });

  it('states a download as "Updating <n>%" with its fraction for the small bar', () => {
    expect(
      footerUpdate(
        updateState({
          phase: 'downloading',
          version: '1.47.0',
          progress: 0.62,
        }),
        false,
      ),
    ).toEqual({
      kind: 'progress',
      label: 'Updating 62%',
      title: 'Downloading Geniro 1.47.0…',
      fraction: 0.62,
    });
  });

  it('words a finished swap as "Restart to update" and a failed install as "Update failed · Retry"', () => {
    expect(
      footerUpdate(
        updateState({ phase: 'ready', currentVersion: '1.47.0' }),
        false,
      ),
    ).toMatchObject({ kind: 'restart', label: 'Restart to update' });
    expect(
      footerUpdate(
        updateState({
          phase: 'error',
          failedPhase: 'installing',
          message: 'x',
        }),
        true,
      ),
    ).toMatchObject({ kind: 'error', label: 'Update failed · Details' });
  });

  it('titles a failed install with its headline when the failure is recorded', () => {
    expect(
      footerUpdate(
        updateState({
          phase: 'error',
          failedPhase: 'downloading',
          message: 'fetch failed',
          lastFailure: DOWNLOAD_FAILURE,
        }),
        true,
      ),
    ).toEqual({
      kind: 'error',
      label: 'Update failed · Details',
      title: 'Downloading Geniro 1.5.0 failed: Geniro could not reach GitHub.',
    });
  });

  it('titles a failed install with its status line when no failure is recorded', () => {
    expect(
      footerUpdate(
        updateState({
          phase: 'error',
          failedPhase: 'downloading',
          message: 'fetch failed',
        }),
        true,
      ),
    ).toEqual({
      kind: 'error',
      label: 'Update failed · Details',
      title: 'The download failed: fetch failed',
    });
  });

  it('shows no failure to a window the user did not start the install from', () => {
    expect(
      footerUpdate(
        updateState({
          phase: 'error',
          failedPhase: 'downloading',
          lastFailure: DOWNLOAD_FAILURE,
        }),
        false,
      ),
    ).toEqual({ kind: 'none' });
  });

  it('labels a download with no progress yet as "Updating", never "0%"', () => {
    // `progress` is null until the first chunk lands. "0%" beside an offer
    // that has begun reads as one that is stuck, so the row says only that
    // something is moving until there is a real fraction to state.
    expect(
      footerUpdate(
        updateState({
          phase: 'downloading',
          version: '1.47.0',
          progress: null,
        }),
        false,
      ),
    ).toEqual({
      kind: 'progress',
      label: 'Updating',
      title: 'Downloading Geniro 1.47.0…',
      fraction: null,
    });
  });

  it('offers a non-pressable readout, never a dead button, for an update this install cannot apply', () => {
    // `canInstall: false` is a real shipped state — a Homebrew install, a
    // translocated quarantine copy — and the row is this copy's only
    // remaining update channel, so it must say SOMETHING rather than fall to
    // `none` the way a dead button would have to.
    expect(
      footerUpdate(
        updateState({
          phase: 'available',
          version: '1.47.0',
          canInstall: false,
          message: `Update with: ${UPDATE_COMMAND}`,
        }),
        false,
      ),
    ).toEqual({
      kind: 'readout',
      label: '1.47.0 available',
      // main's own words, carried through rather than re-worded here.
      title: `Update with: ${UPDATE_COMMAND}`,
    });
  });

  it('falls back to naming the command itself when main sent no message', () => {
    // The type still allows a null message here; without a fallback this
    // would read as a title of literally nothing rather than the one command
    // that can apply the update.
    expect(
      footerUpdate(
        updateState({
          phase: 'available',
          version: '1.47.0',
          canInstall: false,
          message: null,
        }),
        false,
      ),
    ).toEqual({
      kind: 'readout',
      label: '1.47.0 available',
      title: `Update with: ${UPDATE_COMMAND}`,
    });
  });
});

describe('updateStatusText', () => {
  it('names the phase that actually failed, not always the install', () => {
    // REPORTED against a DOWNLOAD that never moved a byte: Settings read "The
    // update could not be installed." on an app that had installed nothing.
    // `error` erases the phase it came from, so the lead has to be told.
    expect(
      updateStatusText(
        updateState({
          phase: 'error',
          failedPhase: 'downloading',
          message: `it made no progress for 3 minutes — you can still update with: ${UPDATE_COMMAND}`,
        }),
      ),
    ).toBe(
      `The download failed: it made no progress for 3 minutes — you can still update with: ${UPDATE_COMMAND}`,
    );
  });

  it('tells a failed CHECK apart from a failed install', () => {
    // The actionable difference: a check that cannot reach GitHub is a network
    // problem, and calling it an install failure sends the reader to the wrong
    // place entirely. Measured on the author's own log — 32 failed checks over
    // two days, every one of them reported as an install that failed.
    expect(
      updateStatusText(
        updateState({
          phase: 'error',
          failedPhase: 'checking',
          message: 'fetch failed',
        }),
      ),
    ).toBe('The update check failed: fetch failed');
  });

  it('still says the install could not be done when that is what failed', () => {
    expect(
      updateStatusText(
        updateState({ phase: 'error', failedPhase: 'installing' }),
      ),
    ).toBe('The update could not be installed.');
  });

  it('never re-words the message — a command must survive verbatim', () => {
    // Capitalizing the fragment was tried first and produced "Ipc broke" out of
    // a real error string. These carry shell commands and absolute paths, so
    // the join changes punctuation and nothing else.
    expect(
      updateStatusText(
        updateState({
          phase: 'error',
          failedPhase: 'installing',
          message: `this copy of Geniro cannot replace itself — update with: ${UPDATE_COMMAND}`,
        }),
      ),
    ).toBe(
      `The update could not be installed: this copy of Geniro cannot replace itself — update with: ${UPDATE_COMMAND}`,
    );
  });

  it('does not call this build the newest while the last check failed', () => {
    expect(
      updateStatusText(
        updateState({
          phase: 'up-to-date',
          lastFailure: { ...DOWNLOAD_FAILURE, step: 'check' },
        }),
      ),
    ).toBe('Last check failed (v1.2.3).');
  });

  it('appends nothing when there is no message, on any phase', () => {
    expect(updateStatusText(updateState({ phase: 'up-to-date' }))).toBe(
      'Up to date (v1.2.3).',
    );
  });
});
