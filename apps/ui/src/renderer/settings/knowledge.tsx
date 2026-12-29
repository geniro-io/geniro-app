import { useState } from 'react';

import {
  DEFAULT_KNOWLEDGE,
  type KnowledgeSettings,
} from '../../shared/contracts';
import { ErrorBanner } from '../components/error-banner';
import { DataState, LoadingState } from '../components/load-state';
import { SettingsGroup } from '../components/settings-group';
import { SettingsPanel, SettingsPanelRow } from '../components/settings-panel';
import { Button } from '../components/ui/button';
import { Select } from '../components/ui/select';
import { Switch } from '../components/ui/switch';
import { type DaemonApis, describeDaemonError } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';
import { useKnowledgeCounts } from '../knowledge/use-knowledge';
import { KNOWLEDGE_SETTINGS } from './catalog/knowledge';
import { PageBanner } from './page-banner';
import { KNOWLEDGE_AGENT_WRITES } from './setting-choices';
import { settingRow } from './settings-catalog';
import { useSettingsSave } from './settings-save';
import { useNestedSetting } from './use-nested-setting';

/**
 * Settings → Knowledge and search → Documents: whether agents get the knowledge tools and index, what
 * happens to a document an agent saves, and the way to the documents themselves.
 */
export function Knowledge({
  apis,
  client,
  onOpenKnowledge,
}: {
  apis: DaemonApis | null;
  client: DaemonClient | null;
  /** Opens the Knowledge page; its row is left out without it. */
  onOpenKnowledge?: () => void;
}): React.JSX.Element {
  const setting = useNestedSetting('knowledge');
  const knowledge = setting.value;
  const [error, setError] = useState<string | null>(null);
  const save = useSettingsSave();
  const counts = useKnowledgeCounts(apis, client);

  const current = knowledge ?? DEFAULT_KNOWLEDGE;

  const saveSettings = (patch: Partial<KnowledgeSettings>): void => {
    setError(null);
    save
      .track(
        Object.keys(patch).map((field) => `knowledge:${field}`),
        () => setting.change(patch),
        () => saveSettings(patch),
      )
      .catch((err: unknown) => setError(describeDaemonError(err)));
  };

  const agentWritesLocked = knowledge === null || !current.enabled;
  const pickAgentWrites = (value: string): void => {
    const picked = KNOWLEDGE_AGENT_WRITES.find(({ id }) => id === value);
    if (picked) {
      saveSettings({ agentWrites: picked.id });
    }
  };

  const documentsDescription =
    counts === null
      ? 'Read, edit and review what agents propose.'
      : [
          `${counts.active} ${counts.active === 1 ? 'document' : 'documents'}`,
          counts.waiting > 0 ? `${counts.waiting} to review` : null,
        ]
          .filter((part) => part !== null)
          .join(' · ');

  return (
    <>
      {error === null ? null : (
        <PageBanner>
          <ErrorBanner message={error} onDismiss={() => setError(null)} />
        </PageBanner>
      )}
      <SettingsGroup title="Documents">
        <DataState
          what="knowledge settings"
          data={knowledge}
          error={setting.readError}
          loading={
            <LoadingState className="h-auto">
              Loading knowledge settings…
            </LoadingState>
          }
          onRetry={setting.retry}>
          {() => (
            <SettingsPanel>
              <SettingsPanelRow
                {...settingRow(KNOWLEDGE_SETTINGS.agentKnowledge)}
                htmlFor="settings-knowledge-enabled">
                <Switch
                  id="settings-knowledge-enabled"
                  checked={current.enabled}
                  disabled={knowledge === null}
                  onCheckedChange={(on) => saveSettings({ enabled: on })}
                />
              </SettingsPanelRow>
              <SettingsPanelRow
                {...settingRow(KNOWLEDGE_SETTINGS.agentWrites)}
                htmlFor="settings-knowledge-writes">
                <Select
                  id="settings-knowledge-writes"
                  className="w-auto"
                  aria-label={KNOWLEDGE_SETTINGS.agentWrites.label}
                  groups={[
                    {
                      items: KNOWLEDGE_AGENT_WRITES.map(({ id, label }) => ({
                        value: id,
                        label,
                      })),
                    },
                  ]}
                  value={current.agentWrites}
                  disabled={agentWritesLocked}
                  onValueChange={pickAgentWrites}
                />
              </SettingsPanelRow>
              {onOpenKnowledge === undefined ? null : (
                <SettingsPanelRow
                  {...settingRow(KNOWLEDGE_SETTINGS.documents)}
                  description={documentsDescription}>
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={onOpenKnowledge}>
                    Open
                  </Button>
                </SettingsPanelRow>
              )}
            </SettingsPanel>
          )}
        </DataState>
      </SettingsGroup>
    </>
  );
}
