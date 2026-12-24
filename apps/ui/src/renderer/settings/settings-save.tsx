import { createContext, useContext, useMemo } from 'react';

import { type LiveValue, useLiveValue } from '../components/live-value';
import { SaveState } from '../components/save-state';
import {
  type TrackedSave,
  type TrackedSaveFacts,
  useTrackedSave,
} from '../components/use-tracked-save';

/** A settings write reports itself in the page header's save state. */
export type SettingsSave = Pick<TrackedSave, 'track'>;

const NO_TRACKING: SettingsSave = {
  track: async (write) => {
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
}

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
  const save = useMemo<SettingsSave>(() => ({ track }), [track]);
  return { facts, save };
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
    />
  );
}
