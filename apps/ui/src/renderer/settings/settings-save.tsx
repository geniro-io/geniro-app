import { createContext, useContext, useMemo, useRef } from 'react';

import { type LiveValue, useLiveValue } from '../components/live-value';
import { SaveState } from '../components/save-state';
import {
  type TrackedSave,
  type TrackedSaveFacts,
  useTrackedSave,
} from '../components/use-tracked-save';

/**
 * A settings write reports itself in the page header's save state under the
 * keys it writes: a setting's own name, or `setting:part` for one entry of it.
 * A refused write keeps its Retry until the same key is written again.
 */
export type SettingsSave = Pick<TrackedSave, 'track'>;

const NO_TRACKING: SettingsSave = {
  track: async (_keys, write) => {
    await write();
  },
};

export const SettingsSaveContext = createContext<SettingsSave>(NO_TRACKING);

export function useSettingsSave(): SettingsSave {
  return useContext(SettingsSaveContext);
}

export type SettingsSaveFacts = TrackedSaveFacts;

export interface SettingsSaveState {
  /** Read by SettingsSaveStateView alone, so a write redraws that line and no other. */
  facts: LiveValue<SettingsSaveFacts>;
  save: SettingsSave;
  /** Where the writes stand as a read of settings.json starts, for `isCurrent`. */
  readMark: () => number;
  /**
   * Whether a read started at `mark` still says what `setting` holds: false
   * when a write of it was on its way at any moment of that read.
   */
  isCurrent: (setting: string, mark: number) => boolean;
}

const settingOf = (key: string): string => key.split(':')[0]!;

const READ_ONLY_CODE = /\b(?:EACCES|EPERM|EROFS)\b/;

/**
 * The reason a refused write can name. main writes settings.json through a
 * temp file beside it, so only the error code in the message tells why.
 */
export function saveFailureReason(message: string | null): string | null {
  return message !== null && READ_ONLY_CODE.test(message)
    ? 'the settings file is read-only'
    : null;
}

export function useSettingsSaveState(): SettingsSaveState {
  const { facts, track } = useTrackedSave({ reasonOf: saveFailureReason });
  const clock = useRef(0);
  const writes = useRef(new Map<string, { at: number; open: number }>());
  return useMemo<SettingsSaveState>(() => {
    const note = (keys: readonly string[], change: 1 | -1): void => {
      clock.current += 1;
      for (const setting of new Set(keys.map(settingOf))) {
        const open = (writes.current.get(setting)?.open ?? 0) + change;
        writes.current.set(setting, { at: clock.current, open });
      }
    };
    return {
      facts,
      save: {
        track: async (keys, write, again) => {
          note(keys, 1);
          try {
            await track(keys, write, again);
          } finally {
            note(keys, -1);
          }
        },
      },
      readMark: () => clock.current,
      isCurrent: (setting, mark) => {
        const last = writes.current.get(setting);
        return last === undefined || (last.open === 0 && last.at <= mark);
      },
    };
  }, [facts, track]);
}

/** The page's save state, drawn from its store alone. */
export function SettingsSaveStateView({
  facts,
}: {
  facts: LiveValue<SettingsSaveFacts>;
}): React.JSX.Element | null {
  const { kind, reason, retry } = useLiveValue(facts);
  if (kind === null) {
    return null;
  }
  return (
    <SaveState
      state={kind}
      onRetry={retry ?? undefined}
      errorReason={reason ?? undefined}
      fades
    />
  );
}
