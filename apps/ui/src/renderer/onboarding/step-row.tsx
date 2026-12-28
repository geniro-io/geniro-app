import { useEffect, useId, useRef, useState } from 'react';

import {
  applySettingsDeepPatch,
  type SearchModelState,
  type Settings,
  type SettingsDeepPatch,
} from '../../shared/contracts';
import { SEARCH_MODEL_FAILURE_SENTENCES } from '../../shared/search-model';
import { SettingsPanelRow } from '../components/settings-panel';
import { Button } from '../components/ui/button';
import { Expand } from '../components/ui/expand';
import { ProgressBar } from '../components/ui/progress-bar';
import { formatBytes } from '../format-bytes';
import { isRemoteRuntime } from '../remote/remote-session';
import { messageOf, searchModelLine } from '../settings/search-model-state';
import type { CatalogEntry } from '../settings/settings-catalog';

/** Runs one write after the ones before it, so two never race in main. */
export type SettingsWriteQueue = (
  write: () => Promise<Settings>,
) => Promise<Settings>;

/** A setting's row: its catalog label and line, and "Why?" opening the catalog's explanation. */
export function StepRow({
  entry,
  label,
  htmlFor,
  note,
  error,
  layout,
  disabled = false,
  macOnly = false,
  selfLocked = false,
  attention,
  children,
}: {
  entry: CatalogEntry;
  /** In place of the catalog label, where the step needs plainer words. */
  label?: string;
  htmlFor?: string;
  /** A second line under the description: a download, a default, a warning. */
  note?: React.ReactNode;
  error?: React.ReactNode;
  layout?: 'inline' | 'choice' | 'block';
  disabled?: boolean;
  /** A setting a paired phone may not change; a catalog `desktopOnly` entry is one already. */
  macOnly?: boolean;
  /** The control locks and dims itself, so a locked row's text stays readable. */
  selfLocked?: boolean;
  /** See `SettingsPanelRow`. */
  attention?: boolean;
  children: React.ReactNode;
}): React.JSX.Element {
  const [why, setWhy] = useState(false);
  const whyId = useId();
  const explanation = entry.why ?? entry.help;
  const locked = (macOnly || entry.desktopOnly === true) && isRemoteRuntime();
  return (
    <div
      data-slot="onboarding-setting"
      data-setting-id={entry.id}
      data-locked={locked ? 'true' : undefined}
      className={
        disabled || (locked && !selfLocked) ? 'opacity-45' : undefined
      }>
      <SettingsPanelRow
        label={label ?? entry.label}
        htmlFor={htmlFor}
        layout={layout}
        attention={attention}
        error={error}
        description={
          <>
            {entry.description}
            {note === undefined || note === null ? null : (
              <span className="block">{note}</span>
            )}
            {locked ? (
              <span className="block">Change this on your Mac.</span>
            ) : null}
            {explanation === undefined ? null : (
              <span className="block">
                <Button
                  variant="link"
                  size="sm"
                  aria-expanded={why}
                  aria-controls={whyId}
                  className="h-auto w-fit p-0 text-[12px] font-normal text-hint underline decoration-dotted underline-offset-2"
                  onClick={() => setWhy((open) => !open)}>
                  Why?
                </Button>
              </span>
            )}
          </>
        }>
        {locked && !selfLocked ? (
          <fieldset disabled className="contents">
            {children}
          </fieldset>
        ) : (
          children
        )}
      </SettingsPanelRow>
      <Expand open={why} id={whyId}>
        <div className="flex flex-col gap-[6px] px-[14px] pb-[10px] text-[12.5px] leading-[1.45] text-muted-foreground">
          {(explanation ?? '').split('\n\n').map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
      </Expand>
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
