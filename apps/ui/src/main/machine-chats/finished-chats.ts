import { z } from 'zod';

import type { DaemonHandle } from '../../shared/contracts';
import { type FinishedOracle, readChatWorktrees } from '../worktree-service';
import { askDaemon } from './daemon-json';

/** A chat the daemon does not know may still be starting in its folder. */
const STARTING_MS = 60 * 60_000;

/** TWIN: `FinishedChatsSchema` in `apps/daemon/src/v1/machine-chats/machine-chats.types.ts`. */
const answerSchema = z.object({
  archived: z.array(z.string()),
  unknown: z.array(z.string()),
});

/**
 * Which chats started here by another Geniro are over. `givenUp`: that Geniro
 * says a chat this daemon does not know never started.
 */
export function finishedChats(
  handle: () => DaemonHandle | null,
  { givenUp = false }: { givenUp?: boolean } = {},
): FinishedOracle {
  return async (runIds) => {
    const daemon = handle();
    if (daemon === null) {
      return null;
    }
    const { archived, unknown } = answerSchema.parse(
      await askDaemon(daemon, 'POST', '/v1/machine-exchange/chats/finished', {
        runIds,
      }),
    );
    const madeAt = readChatWorktrees();
    const gone = unknown.filter(
      (runId) =>
        givenUp ||
        Date.now() - Date.parse(madeAt.get(runId) ?? '') > STARTING_MS,
    );
    return new Set([...archived, ...gone]);
  };
}
