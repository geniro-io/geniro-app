import { useState } from 'react';

import type {
  Settings,
  SuggestedRepliesSettings,
} from '../../shared/contracts';
import { ErrorBanner } from '../components/error-banner';
import { LoadFailed } from '../components/load-state';
import { SettingsGroup } from '../components/settings-group';
import { SettingsPanel, SettingsPanelRow } from '../components/settings-panel';
import { Button } from '../components/ui/button';
import { type DaemonApis, describeDaemonError } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';
import { useLiveDaemonRead } from '../use-live-daemon-read';
import { settingRow } from './settings-catalog';
import { useSettingsSave } from './settings-save';
import {
  type SuggestedRepliesRowProps,
  SuggestedRepliesRows,
  type SuggestedRepliesSources,
} from './suggested-replies-rows';
import { figuresLine } from './suggested-replies-words';
import { useNestedSetting } from './use-nested-setting';

type Profiles = Pick<Settings, 'recentConfigDirs' | 'configProfiles'>;

/**
 * Settings → General → Suggested replies: the two rows onboarding shows too, and
 * what the last days of suggestions came to.
 */
export function SuggestedRepliesSettingsGroup({
  apis,
  client,
  remote,
  ...sources
}: SuggestedRepliesSources & {
  apis: Pick<DaemonApis, 'suggestedReplies'> | null;
  client?: DaemonClient | null;
  remote: boolean;
}): React.JSX.Element {
  const [profiles, setProfiles] = useState<Profiles>({
    recentConfigDirs: {},
    configProfiles: [],
  });
  const setting = useNestedSetting('suggestedReplies', (settings) =>
    setProfiles({
      recentConfigDirs: settings.recentConfigDirs,
      configProfiles: settings.configProfiles,
    }),
  );
  const [error, setError] = useState<string | null>(null);
  const track = useSettingsSave();

  const save = (patch: Partial<SuggestedRepliesSettings>): void => {
    setError(null);
    track
      .track(
        Object.keys(patch).map((field) => `suggestedReplies:${field}`),
        () => setting.change(patch),
        () => save(patch),
      )
      .catch((err: unknown) => setError(describeDaemonError(err)));
  };

  return (
    <SettingsGroup title="Suggested replies">
      {error === null ? null : (
        <ErrorBanner
          message={error}
          size="sm"
          onDismiss={() => setError(null)}
        />
      )}
      {setting.readError === null ? null : (
        <LoadFailed
          layout="inline"
          what="the suggested replies settings"
          message={setting.readError}
          onRetry={setting.retry}
        />
      )}
      <SettingsPanel>
        <SuggestedRepliesRows
          {...sources}
          row={SettingsRepliesRow}
          idPrefix="settings"
          value={setting.value}
          profiles={profiles}
          onSave={save}
          remote={remote}
        />
        <FiguresRow apis={apis} client={client ?? null} />
      </SettingsPanel>
    </SettingsGroup>
  );
}

function SettingsRepliesRow({
  entry,
  line,
  htmlFor,
  layout,
  attention,
  macNote,
  children,
}: SuggestedRepliesRowProps): React.JSX.Element {
  return (
    <SettingsPanelRow
      {...settingRow(entry)}
      htmlFor={htmlFor}
      layout={layout}
      attention={attention}
      description={[line, macNote].filter(Boolean).join(' ')}>
      {children}
    </SettingsPanelRow>
  );
}

function FiguresRow({
  apis,
  client,
}: {
  apis: Pick<DaemonApis, 'suggestedReplies'> | null;
  client: DaemonClient | null;
}): React.JSX.Element {
  const figures = useLiveDaemonRead(
    apis,
    'suggested-reply-figures',
    (source) => source.suggestedReplies.suggestedReplyFigures(),
    { client },
  );
  const failed = figures.data === null && figures.error !== null;
  return (
    <SettingsPanelRow
      label={`Last ${figures.data?.days ?? 30} days`}
      description={
        failed
          ? 'These figures could not be read.'
          : figures.data === null
            ? '\u00a0'
            : figuresLine(figures.data)
      }>
      {failed ? (
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={figures.reload}>
          Retry
        </Button>
      ) : null}
    </SettingsPanelRow>
  );
}
