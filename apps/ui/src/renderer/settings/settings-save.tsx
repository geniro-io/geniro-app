import { createContext, useContext, useMemo, useRef, useState } from 'react';

import type { SaveStateKind } from '../components/save-state';
import { useLatestCallback } from '../components/use-latest-callback';

export interface SettingsSave {
  /**
   * Runs a settings write and reports it in the page header's save state. A
   * refused write is retried by `again` when the caller passed one — the
   * caller's own action with the same new value, so a screen rolled back on
   * refusal re-applies its change — and by `write` itself otherwise.
   */
  track: (write: () => Promise<unknown>, again?: () => void) => Promise<void>;
}

const NO_TRACKING: SettingsSave = {
  track: async (write) => {
    await write();
  },
};

export const SettingsSaveContext = createContext<SettingsSave>(NO_TRACKING);

export function useSettingsSave(): SettingsSave {
  return useContext(SettingsSaveContext);
}

export interface SettingsSaveState {
  /** `null` until the first write of this visit. */
  kind: SaveStateKind | null;
  message: string | null;
  retry: (() => void) | null;
  save: SettingsSave;
}

/**
 * The page's one save state: the latest write decides it, and a failed write
 * keeps what Retry runs — its `again`, or else the write itself.
 */
export function useSettingsSaveState(): SettingsSaveState {
  const [kind, setKind] = useState<SaveStateKind | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [failed, setFailed] = useState<(() => void) | null>(null);
  const latest = useRef(0);
  const track = useLatestCallback(
    async (
      write: () => Promise<unknown>,
      again?: () => void,
    ): Promise<void> => {
      const ticket = ++latest.current;
      setKind('saving');
      setMessage(null);
      try {
        await write();
        if (ticket === latest.current) {
          setKind('saved');
          setFailed(null);
        }
      } catch (err) {
        if (ticket === latest.current) {
          setKind('error');
          setMessage(err instanceof Error ? err.message : String(err));
          setFailed(
            () => again ?? (() => void track(write).catch(() => undefined)),
          );
        }
        throw err;
      }
    },
    [],
  );
  const save = useMemo<SettingsSave>(() => ({ track }), [track]);
  const retry = useLatestCallback((): void => {
    failed?.();
  }, [failed]);
  return { kind, message, retry: failed === null ? null : retry, save };
}
