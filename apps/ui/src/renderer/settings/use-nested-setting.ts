import { useEffect, useRef, useState } from 'react';

import type { NestedSettingsKey, Settings } from '../../shared/contracts';
import { useLatestCallback } from '../components/use-latest-callback';
import { describeDaemonError } from '../daemon-api';

export interface NestedSetting<K extends NestedSettingsKey> {
  /** Null until the settings are read. */
  value: Settings[K] | null;
  /** Why the settings could not be read; null once they were. */
  readError: string | null;
  /** Reads the settings again after they could not be read. */
  retry: () => void;
  /**
   * Writes only the fields it is given, so a field changed on another device
   * since keeps its value. Rejects with the refusal, the old value back.
   */
  change: (patch: Partial<Settings[K]>) => Promise<void>;
}

/**
 * One nested settings object as settings.json holds it: read again on every
 * settings write, whoever made it. `onRead` is handed each whole read, for the
 * other settings its screen draws.
 */
export function useNestedSetting<K extends NestedSettingsKey>(
  key: K,
  onRead: (settings: Settings) => void = () => undefined,
): NestedSetting<K> {
  const [value, setValue] = useState<Settings[K] | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const reads = useRef(0);
  const writing = useRef(0);

  const read = useLatestCallback((): void => {
    const mine = ++reads.current;
    void window.geniro.getSettings().then(
      (settings) => {
        if (mine !== reads.current || writing.current > 0) {
          return;
        }
        setValue(settings[key]);
        setReadError(null);
        onRead(settings);
      },
      (err: unknown) => {
        if (mine === reads.current) {
          setReadError(describeDaemonError(err));
        }
      },
    );
  }, [key]);

  useEffect(() => {
    read();
    return window.geniro.onSettingsChanged(read);
  }, [read]);

  const change = useLatestCallback(
    async (patch: Partial<Settings[K]>): Promise<void> => {
      const before = value;
      setValue((held) => (held === null ? held : { ...held, ...patch }));
      writing.current += 1;
      try {
        await window.geniro.patchSettings({ [key]: patch });
      } catch (err: unknown) {
        setValue(before);
        throw err;
      } finally {
        writing.current -= 1;
        if (writing.current === 0) {
          read();
        }
      }
    },
    [key, value, read],
  );

  return { value, readError, retry: read, change };
}
