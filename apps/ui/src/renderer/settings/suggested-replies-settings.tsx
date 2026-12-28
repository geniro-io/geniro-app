import { useState } from 'react';

import type {
  Settings,
  SuggestedRepliesSettings,
} from '../../shared/contracts';
import { ErrorBanner } from '../components/error-banner';
import { LoadFailed } from '../components/load-state';
import { OnYourMacValue } from '../components/on-your-mac-value';
import { SettingsGroup } from '../components/settings-group';
import { SettingsPanel, SettingsPanelRow } from '../components/settings-panel';
import { type DaemonApis, describeDaemonError } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';
import { useLiveDaemonRead } from '../use-live-daemon-read';
import { GENERAL_SETTINGS } from './catalog/general';
import { SuggestedReplyPicture } from './setting-pictures';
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
 * Settings → General → Suggested replies: the two rows onboarding shows too, the
 * first saying what the last days of suggestions came to.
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
  const figures = useLiveDaemonRead(
    apis,
    'suggested-reply-figures',
    (source) => source.suggestedReplies.suggestedReplyFigures(),
    { client: client ?? null },
  );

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
          figures={figures.data === null ? null : figuresLine(figures.data)}
        />
        {figures.data === null && figures.error !== null ? (
          <SettingsPanelRow layout="block">
            <LoadFailed
              layout="inline"
              what="how many were shown and used"
              message={figures.error}
              onRetry={figures.reload}
            />
          </SettingsPanelRow>
        ) : null}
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
  valueOnPhone,
  children,
}: SuggestedRepliesRowProps): React.JSX.Element {
  return (
    <>
      <SettingsPanelRow
        {...settingRow(entry)}
        htmlFor={htmlFor}
        layout={layout}
        attention={attention}
        description={line}>
        {valueOnPhone === undefined ? (
          children
        ) : (
          <OnYourMacValue value={valueOnPhone} />
        )}
      </SettingsPanelRow>
      {entry === GENERAL_SETTINGS.suggestedReplies ? (
        <SuggestedReplyPicture />
      ) : null}
    </>
  );
}
