import { Trash2 } from 'lucide-react';

import type { RunConfig } from '../../shared/contracts';
import { ProjectSelect } from '../chats/project-select';
import { isUnboundRunConfig } from '../chats/run-config';
import { RunConfigSummary } from '../chats/run-config-picker';
import { ConfirmActionButton } from '../components/confirm-action-button';
import { SettingsGroup } from '../components/settings-group';
import { SettingsList, SettingsPanelRow } from '../components/settings-panel';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import type { ProjectRef } from './use-projects';

/**
 * The run configurations no listed project owns — saved before configurations
 * belonged to projects, or left by a deleted one — each waiting to be moved
 * into a project or deleted.
 */
export function UnboundRunConfigs({
  configs,
  projects,
  onMove,
  onDelete,
}: {
  configs: readonly RunConfig[];
  projects: readonly ProjectRef[];
  onMove: (configId: string, projectId: string) => void;
  onDelete: (configId: string) => void;
}): React.JSX.Element | null {
  const unbound = configs.filter((config) =>
    isUnboundRunConfig(config, projects),
  );
  if (unbound.length === 0) {
    return null;
  }
  return (
    <div data-slot="unbound-run-configs">
      <SettingsGroup
        title="Run configurations without a project"
        count={unbound.length}
        help="They stay in the + menu under No project until moved.">
        <SettingsList aria-label="Without a project">
          {unbound.map((config) => (
            <SettingsPanelRow
              key={config.id}
              label={config.name}
              description={
                <span className="grid grid-cols-[minmax(0,1fr)]">
                  <RunConfigSummary config={config} projectName={null} />
                </span>
              }>
              <span className="flex shrink-0 items-center gap-[4px] max-sm:gap-[12px]">
                <ProjectSelect
                  variant="ghost"
                  projects={projects}
                  value={null}
                  noneLabel="Move to…"
                  aria-label={`Project for ${config.name}`}
                  onChange={(projectId) => {
                    if (projectId !== null) {
                      onMove(config.id, projectId);
                    }
                  }}
                />
                <ConfirmActionButton
                  variant="ghost"
                  size="icon"
                  className={cn(
                    'shrink-0 rounded-control text-muted-foreground',
                    PHONE_TOUCH_REACH_CLASS,
                  )}
                  aria-label={`Delete ${config.name}`}
                  title="Delete"
                  question={`Delete ${config.name}?`}
                  description="The saved configuration is deleted. Chats it started are kept."
                  confirmLabel="Delete"
                  busyLabel="Deleting…"
                  onConfirm={() => onDelete(config.id)}>
                  <Trash2 className="size-[14px]" aria-hidden />
                </ConfirmActionButton>
              </span>
            </SettingsPanelRow>
          ))}
        </SettingsList>
      </SettingsGroup>
    </div>
  );
}
