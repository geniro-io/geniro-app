import type { ChatShellsService } from '../services/chat-shells.service';

/** A shells service for specs that list no detached command: a stop runs, and closes nothing. */
export const NO_SHELLS = {
  closingEnded: (
    _runId: string,
    _pids: readonly number[],
    stop: () => Promise<unknown>,
  ) => stop(),
} as unknown as ChatShellsService;
