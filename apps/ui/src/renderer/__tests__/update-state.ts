import { type UpdateState } from '../../shared/contracts';

/** An `UpdateState` with only the fields a case cares about spelled out. */
export function updateState(patch: Partial<UpdateState>): UpdateState {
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
