import { useEffect, useRef, useState } from 'react';

import {
  applySettingsDeepPatch,
  type SearchModelState,
  type Settings,
  type SettingsDeepPatch,
} from '../../shared/contracts';
import { SEARCH_MODEL_FAILURE_SENTENCES } from '../../shared/search-model';
import { OnYourMacValue } from '../components/on-your-mac-value';
import { SettingsPanelRow } from '../components/settings-panel';
import { ProgressBar } from '../components/ui/progress-bar';
import { formatBytes } from '../format-bytes';
import { isRemoteRuntime } from '../remote/remote-session';
import { messageOf, searchModelLine } from '../settings/search-model-state';
import type { CatalogEntry } from '../settings/settings-catalog';

/** Runs one write after the ones before it, so two never race in main. */
export type SettingsWriteQueue = (
  write: () => Promise<Settings>,
) => Promise<Settings>;

/** A setting's row, worded by its catalog entry, its longer explanation behind a "?". */
export function StepRow({
  entry,
  htmlFor,
  note,
  error,
  layout,
  disabled = false,
  macOnly = false,
  macValue,
  children,
}: {
  entry: CatalogEntry;
  htmlFor?: string;
  /** In place of the entry's line: a download, an import's result. */
  note?: React.ReactNode;
  error?: React.ReactNode;
  layout?: 'inline' | 'choice';
  disabled?: boolean;
  /** A setting a paired phone may not change; a catalog `desktopOnly` entry is one already. */
  macOnly?: boolean;
  /** What a locked row says it stands at, beside "On your Mac". */
  macValue?: string;
  children: React.ReactNode;
}): React.JSX.Element {
  const locked = (macOnly || entry.desktopOnly === true) && isRemoteRuntime();
  return (
    <div
      data-slot="onboarding-setting"
      data-setting-id={entry.id}
      data-locked={locked ? 'true' : undefined}
      className={disabled ? 'opacity-45' : undefined}>
      <SettingsPanelRow
        label={entry.label}
        htmlFor={locked ? undefined : htmlFor}
        layout={locked ? 'inline' : layout}
        hint={entry.why ?? entry.help}
        hintReach={locked || htmlFor === undefined ? undefined : 'past'}
        error={error}
        description={note ?? entry.description}>
        {locked ? <OnYourMacValue value={macValue} /> : children}
      </SettingsPanelRow>
    </div>
  );
}

export function searchNote(state: SearchModelState | null): React.ReactNode {
  if (state === null) {
    return null;
  }
  const total = formatBytes(state.totalBytes);
  switch (state.phase) {
    case 'unsupported':
    case 'off':
      return searchModelLine(state);
    case 'downloading':
      return (
        <span className="inline-flex min-w-0 items-center gap-[8px]">
          <span>
            Downloading the search model · {formatBytes(state.receivedBytes)} of{' '}
            {total}
          </span>
          <ProgressBar
            fraction={
              state.totalBytes > 0
                ? state.receivedBytes / state.totalBytes
                : null
            }
            label="Downloading the search model"
            className="w-[72px] shrink-0"
          />
        </span>
      );
    case 'checking':
      return 'Checking the download…';
    case 'failed':
      return state.reason === null
        ? 'The download did not finish. Search keeps matching words.'
        : `${SEARCH_MODEL_FAILURE_SENTENCES[state.reason]} Search keeps matching words.`;
    default:
      return null;
  }
}

/**
 * One onboarding step's settings: read once, every change shown at once and
 * written through `enqueue`; only the newest write's result is kept, and a
 * failed one re-reads what main holds.
 */
export function useStepSettings({
  enqueue,
  onError,
  onLoaded,
}: {
  enqueue: SettingsWriteQueue;
  onError: (message: string) => void;
  onLoaded?: (settings: Settings) => void;
}): {
  settings: Settings | null;
  write: (
    patch: SettingsDeepPatch,
    send?: () => Promise<Settings>,
  ) => Promise<void>;
  reload: () => void;
} {
  const [settings, setSettings] = useState<Settings | null>(null);
  const lastWrite = useRef(0);

  const reload = (): void => {
    window.geniro
      .getSettings()
      .then(setSettings, (err: unknown) => onError(messageOf(err)));
  };

  useEffect(() => {
    let mounted = true;
    window.geniro.getSettings().then(
      (loaded) => {
        if (mounted) {
          setSettings(loaded);
          onLoaded?.(loaded);
        }
      },
      (err: unknown) => onError(messageOf(err)),
    );
    return () => {
      mounted = false;
    };
  }, []);

  const write = (
    patch: SettingsDeepPatch,
    send: () => Promise<Settings> = () => window.geniro.patchSettings(patch),
  ): Promise<void> => {
    const seq = ++lastWrite.current;
    setSettings((prev) => prev && applySettingsDeepPatch(prev, patch));
    return enqueue(send).then(
      (saved) => {
        if (seq === lastWrite.current) {
          setSettings(saved);
        }
      },
      (err: unknown) => {
        onError(messageOf(err));
        return window.geniro.getSettings().then(setSettings, () => undefined);
      },
    );
  };

  return { settings, write, reload };
}
