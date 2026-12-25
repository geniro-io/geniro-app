import { useRef, useState } from 'react';

import { type LiveValue, useOwnLiveValue } from '../components/live-value';
import { useDebouncedPersist } from '../components/use-debounced-persist';
import { useLatestCallback } from '../components/use-latest-callback';
import type { SettingsSave } from './settings-save';

export type StoredTextKey =
  'commandCenterInstructions' | 'customInstructions' | 'replyLanguage';

export interface StoredText {
  text: LiveValue<string>;
  /** Saves what was typed once the typing pauses. */
  schedule: (typed: string) => void;
  /** Takes what a read of settings.json found. */
  adopt: (value: string) => void;
  /** The setting was changed elsewhere under text typed here: neither is written over until the user picks. */
  changedElsewhere: boolean;
  /** Takes the text saved elsewhere in place of what was typed. */
  reload: () => void;
  /** Saves what was typed in place of the text saved elsewhere. */
  keepMine: () => void;
}

/**
 * A setting typed as text. A write goes through only while settings.json still
 * holds what this field last read, so text saved on another device is never
 * replaced by an older copy of it.
 */
export function useStoredText(
  setting: StoredTextKey,
  {
    save,
    savable,
    toStored = (typed) => typed,
    onError,
  }: {
    save: SettingsSave;
    savable: (typed: string) => boolean;
    toStored?: (typed: string) => string;
    onError: (err: unknown) => void;
  },
): StoredText {
  const text = useOwnLiveValue('');
  const stored = useRef<string | null>(null);
  const theirs = useRef<string | null>(null);
  const [changedElsewhere, setChangedElsewhere] = useState(false);
  const writes = useRef<Promise<unknown>>(Promise.resolve());

  const setTheirs = (value: string | null): void => {
    theirs.current = value;
    setChangedElsewhere(value !== null);
  };

  const send = async (typed: string): Promise<void> => {
    const next = toStored(typed);
    if (theirs.current !== null || next === stored.current) {
      return;
    }
    const result = await window.geniro.applySettingsChange({
      patch: { [setting]: next },
      expected: { [setting]: stored.current ?? '' },
    });
    if (result.ok) {
      stored.current = next;
      return;
    }
    if (result.reason !== 'changed') {
      throw new Error(result.message);
    }
    adopt((await window.geniro.getSettings())[setting]);
  };

  const persist = useDebouncedPersist(
    async (typed: string): Promise<void> => {
      const write = writes.current.then(() =>
        save.track([setting], () => send(typed), saveNow),
      );
      writes.current = write.catch(() => undefined);
      try {
        await write;
      } catch (err) {
        onError(err);
        throw err;
      }
    },
    (typed) => theirs.current === null && savable(typed),
  );

  const saveNow = useLatestCallback((): void => {
    persist.schedule(text.get());
    void persist.flush().catch(() => undefined);
  }, []);

  const take = (value: string): void => {
    stored.current = value;
    setTheirs(null);
    text.set(value);
    if (persist.dirtyRef.current) {
      persist.schedule(value);
    }
  };

  const adopt = useLatestCallback((value: string): void => {
    const held = stored.current;
    const typed = toStored(text.get());
    if (held === null || typed === held) {
      if (value !== held) {
        take(value);
      }
    } else if (typed === value) {
      stored.current = value;
      setTheirs(null);
    } else if (value !== held) {
      setTheirs(value);
    } else if (theirs.current !== null) {
      setTheirs(null);
      persist.schedule(text.get());
    }
  }, []);

  const reload = useLatestCallback((): void => {
    if (theirs.current !== null) {
      take(theirs.current);
    }
  }, []);

  const keepMine = useLatestCallback((): void => {
    stored.current = theirs.current;
    setTheirs(null);
    saveNow();
  }, []);

  return {
    text,
    schedule: persist.schedule,
    adopt,
    changedElsewhere,
    reload,
    keepMine,
  };
}
