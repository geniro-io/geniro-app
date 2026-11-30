import { ArrowUpRight } from 'lucide-react';
import { useEffect, useState } from 'react';

import {
  DEFAULT_KNOWLEDGE,
  type KnowledgeAgentWrites,
  type KnowledgeSettings,
} from '../../shared/contracts';
import { ErrorBanner } from '../components/error-banner';
import { SettingsGroup, SettingsGroups } from '../components/settings-group';
import { SettingsPanel, SettingsPanelRow } from '../components/settings-panel';
import { Button } from '../components/ui/button';
import { SegmentedControl } from '../components/ui/segmented-control';
import { Switch } from '../components/ui/switch';
import { KNOWLEDGE_SETTINGS } from './catalog/knowledge';
import { settingRow } from './settings-catalog';
import { useSettingsSave } from './settings-save';

const AGENT_WRITES: { id: KnowledgeAgentWrites; label: string }[] = [
  { id: 'direct', label: 'Saved at once' },
  { id: 'review', label: 'Wait for my review' },
  { id: 'off', label: 'Agents only read' },
];

/**
 * Settings → Knowledge: whether agents get the knowledge tools and index, what
 * happens to a document an agent saves, and the way to the documents themselves.
 */
export function Knowledge({
  onOpenKnowledge,
}: {
  /** Opens the Knowledge page; the Documents row is left out without it. */
  onOpenKnowledge?: () => void;
}): React.JSX.Element {
  const [knowledge, setKnowledge] = useState<KnowledgeSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const save = useSettingsSave();

  useEffect(() => {
    void window.geniro
      .getSettings()
      .then((settings) => setKnowledge(settings.knowledge))
      .catch((err: unknown) => setError(String(err)));
  }, []);

  const current = knowledge ?? DEFAULT_KNOWLEDGE;

  const saveSettings = (next: KnowledgeSettings): void => {
    const before = knowledge;
    setKnowledge(next);
    setError(null);
    save
      .track(
        () => window.geniro.updateSettings({ knowledge: next }),
        () => saveSettings(next),
      )
      .catch((err: unknown) => {
        setKnowledge(before);
        setError(String(err));
      });
  };

  return (
    <SettingsGroups>
      {error !== null && (
        <ErrorBanner message={error} onDismiss={() => setError(null)} />
      )}
      <SettingsGroup title="Agent knowledge">
        <SettingsPanel>
          <SettingsPanelRow
            {...settingRow(KNOWLEDGE_SETTINGS.agentKnowledge)}
            htmlFor="settings-knowledge-enabled"
            description="Agents find and read documents, whatever their CLI. Off, they get no knowledge tools and no index — the documents stay here to edit.">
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
            description="Saved at once: agents find an agent's document by search right away; it stays out of every chat's index until you load it there. Wait for my review: a new document or change waits for you first.">
            <div id="settings-knowledge-agent-writes">
              <SegmentedControl
                ariaLabel="Agent writes"
                options={AGENT_WRITES}
                value={current.agentWrites}
                disabled={knowledge === null || !current.enabled}
                onSelect={(value) =>
                  saveSettings({ ...current, agentWrites: value })
                }
              />
            </div>
          </SettingsPanelRow>
        </SettingsPanel>
      </SettingsGroup>
      {onOpenKnowledge === undefined ? null : (
        <SettingsPanel>
          <SettingsPanelRow
            label="Documents"
            hint="Knowledge documents are longer notes, such as a project's rules, a design guide or a how-to, that you or an agent wrote once so it does not have to be explained again. Agents search and read them when a task needs them. You edit them in the Knowledge section of the app."
            description="The documents themselves: read, edit and review what agents propose.">
            <Button
              type="button"
              variant="outline"
              size="sm"
              title="Open the Knowledge page with every document."
              onClick={onOpenKnowledge}>
              Open Knowledge
              <ArrowUpRight />
            </Button>
          </SettingsPanelRow>
        </SettingsPanel>
      )}
    </SettingsGroups>
  );
}
