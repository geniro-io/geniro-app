import { ArrowUpRight } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
  DEFAULT_KNOWLEDGE,
  type KnowledgeSettings,
} from '../../shared/contracts';
import { ErrorBanner } from '../components/error-banner';
import { DataState, LoadingState } from '../components/load-state';
import { SettingsGroup, SettingsGroups } from '../components/settings-group';
import { SettingsPanel, SettingsPanelRow } from '../components/settings-panel';
import { Button } from '../components/ui/button';
import { SegmentedControl } from '../components/ui/segmented-control';
import { Select } from '../components/ui/select';
import { Switch } from '../components/ui/switch';
import { PHONE_TOUCH_REACH_TALL_CLASS } from '../components/ui/touch-reach';
import { useLatestCallback } from '../components/use-latest-callback';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { type DaemonApis, describeDaemonError } from '../daemon-api';
import type { DaemonClient } from '../daemon-client';
import { useKnowledgeCounts } from '../knowledge/use-knowledge';
import { isRemoteRuntime } from '../remote/remote-session';
import { KNOWLEDGE_SETTINGS } from './catalog/knowledge';
import { KNOWLEDGE_AGENT_WRITES } from './setting-choices';
import { settingRow } from './settings-catalog';
import { useSettingsSave } from './settings-save';

const DOCUMENTS_HINT =
  "Knowledge documents are longer notes, such as a project's rules, a design guide or a how-to, that you or an agent wrote once so it does not have to be explained again. Agents search and read them when a task needs them. You edit them in the Knowledge section of the app.";

const DOCUMENTS_FALLBACK =
  'The documents themselves: read, edit and review what agents propose.';

/**
 * Settings → Knowledge: whether agents get the knowledge tools and index, what
 * happens to a document an agent saves, and the way to the documents themselves.
 */
export function Knowledge({
  apis,
  client,
  onOpenKnowledge,
}: {
  apis: DaemonApis | null;
  client: DaemonClient | null;
  /** Opens the Knowledge page; the Documents row is left out without it. */
  onOpenKnowledge?: () => void;
}): React.JSX.Element {
  const [knowledge, setKnowledge] = useState<KnowledgeSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useSettingsSave();
  const counts = useKnowledgeCounts(apis, client);
  const narrow = useNarrowViewport();
  // A zoomed Mac window is narrow too, and keeps its segments.
  const phone = isRemoteRuntime() && narrow;

  const readSettings = useLatestCallback((): void => {
    void window.geniro
      .getSettings()
      .then((settings) => setKnowledge(settings.knowledge))
      .catch((err: unknown) => setError(describeDaemonError(err)));
  }, []);

  useEffect(readSettings, [readSettings]);

  const current = knowledge ?? DEFAULT_KNOWLEDGE;

  const saveSettings = (next: KnowledgeSettings): void => {
    const before = knowledge;
    setKnowledge(next);
    setError(null);
    save
      .track(
        ['knowledge'],
        () => window.geniro.updateSettings({ knowledge: next }),
        () => saveSettings(next),
      )
      .catch((err: unknown) => {
        setKnowledge(before);
        setError(describeDaemonError(err));
      });
  };

  const agentWritesLocked = knowledge === null || !current.enabled;
  const pickAgentWrites = (value: string): void => {
    const picked = KNOWLEDGE_AGENT_WRITES.find(({ id }) => id === value);
    if (picked) {
      saveSettings({ ...current, agentWrites: picked.id });
    }
  };

  const documentsDescription =
    counts === null
      ? DOCUMENTS_FALLBACK
      : `${counts.active} ${counts.active === 1 ? 'document' : 'documents'} · ${counts.waiting} waiting for review`;

  return (
    <SettingsGroups>
      {error !== null && knowledge !== null && (
        <ErrorBanner message={error} onDismiss={() => setError(null)} />
      )}
      <SettingsGroup title="Agent knowledge">
        <DataState
          what="knowledge settings"
          data={knowledge}
          error={error}
          loading={
            <LoadingState className="h-auto">
              Loading knowledge settings…
            </LoadingState>
          }
          onRetry={() => {
            setError(null);
            readSettings();
          }}>
          {() => (
            <SettingsPanel>
              <SettingsPanelRow
                {...settingRow(KNOWLEDGE_SETTINGS.agentKnowledge)}
                htmlFor="settings-knowledge-enabled"
                description={KNOWLEDGE_SETTINGS.agentKnowledge.description}>
                <Switch
                  id="settings-knowledge-enabled"
                  checked={current.enabled}
                  disabled={knowledge === null}
                  onCheckedChange={(on) =>
                    saveSettings({ ...current, enabled: on })
                  }
                />
              </SettingsPanelRow>
              <SettingsPanelRow
                {...settingRow(KNOWLEDGE_SETTINGS.agentWrites)}
                layout="choice"
                description="Wait for my review: a new document or change waits for you first.">
                {phone ? (
                  <Select
                    aria-label="Agent writes"
                    className={PHONE_TOUCH_REACH_TALL_CLASS}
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
                ) : (
                  <SegmentedControl
                    ariaLabel="Agent writes"
                    options={KNOWLEDGE_AGENT_WRITES}
                    value={current.agentWrites}
                    disabled={agentWritesLocked}
                    size={narrow ? 'touch' : 'default'}
                    onSelect={pickAgentWrites}
                  />
                )}
              </SettingsPanelRow>
            </SettingsPanel>
          )}
        </DataState>
      </SettingsGroup>
      {onOpenKnowledge === undefined ? null : (
        <SettingsPanel>
          <SettingsPanelRow
            label="Documents"
            description={documentsDescription}
            action>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              title={DOCUMENTS_HINT}
              onClick={onOpenKnowledge}>
              <ArrowUpRight />
              Open Knowledge
            </Button>
          </SettingsPanelRow>
        </SettingsPanel>
      )}
    </SettingsGroups>
  );
}
