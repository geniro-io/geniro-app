import { useEffect, useRef, useSyncExternalStore } from 'react';

import type { ManagerNotices } from '../chats/use-manager-notices';
import { useManagerNotices } from '../chats/use-manager-notices';
import { useLatestCallback } from '../components/use-latest-callback';
import type { DaemonApis } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';
import { type BoardWait, boardWaitsOf } from './board-attention';
import {
  type CommandCenterBoardState,
  useCommandCenterBoard,
} from './use-command-center-board';

/** The board and the manager's notices, read once by the shell for every screen that counts what waits. */
export interface CommandCenterShared {
  board: CommandCenterBoardState;
  managerNotices: ManagerNotices;
}

/** Where the shell's one reading is held, so the command center redraws on it without the whole shell. */
export interface CommandCenterSharedStore {
  get: () => CommandCenterShared | null;
  set: (shared: CommandCenterShared) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createCommandCenterSharedStore(): CommandCenterSharedStore {
  let held: CommandCenterShared | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => held,
    set: (shared) => {
      held = shared;
      for (const listener of listeners) {
        listener();
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

const NO_STORE: CommandCenterSharedStore = {
  get: () => null,
  set: () => undefined,
  subscribe: () => () => undefined,
};

/** The shell's reading as it stands; null while there is no store or nothing was read yet. */
export function useCommandCenterShared(
  store: CommandCenterSharedStore | undefined,
): CommandCenterShared | null {
  const source = store ?? NO_STORE;
  return useSyncExternalStore(source.subscribe, source.get);
}

function waitsKey(waits: ReadonlyMap<string, BoardWait>): string {
  return [...waits]
    .map(([runId, wait]) => `${runId}:${wait}`)
    .sort()
    .join('|');
}

/**
 * Reads the command center's board and the manager's notices once for the
 * whole app, drawing nothing: it puts them in `store` for the command center
 * and reports what each thread's Inbox card waits on (`boardWaitsOf`) when
 * that changes, for the Chats page's waiting count and Needs you filter.
 */
export function CommandCenterReader({
  apis,
  client,
  store,
  onBoardWaits,
}: {
  apis: DaemonApis;
  client: DaemonClient | null;
  store: CommandCenterSharedStore;
  onBoardWaits: (waits: ReadonlyMap<string, BoardWait>) => void;
}): null {
  const board = useCommandCenterBoard(apis, client, true);
  const managerNotices = useManagerNotices(apis, client);
  useEffect(() => {
    store.set({ board, managerNotices });
  }, [store, board, managerNotices]);
  const waits = boardWaitsOf(board.cards, managerNotices);
  const key = waitsKey(waits);
  const waitsRef = useRef(waits);
  waitsRef.current = waits;
  const report = useLatestCallback(
    () => onBoardWaits(waitsRef.current),
    [onBoardWaits],
  );
  useEffect(() => {
    report();
  }, [key, report]);
  return null;
}
