import { Bookmark, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';

import type { RunConfig } from '../../shared/contracts';
import { ProjectSelect } from '../chats/project-select';
import { isUnboundRunConfig } from '../chats/run-config';
import { RunConfigSummary } from '../chats/run-config-picker';
import { ConfirmActionButton } from '../components/confirm-action-button';
import { SettingsList, SettingsPanelRow } from '../components/settings-panel';
import { FoldChevron } from '../components/ui/fold-chevron';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import type { ProjectRef } from './use-projects';

/**
 * The saved setups no listed project owns — saved before setups belonged to
 * projects, or left by a deleted one — each waiting to be moved
 * into a project or deleted. One line under the projects says how many there
 * are and opens the list below itself, where nothing stands to be moved.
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
  const [open, setOpen] = useState(false);
  const listId = useId();
  const unbound = configs.filter((config) =>
    isUnboundRunConfig(config, projects),
  );
  if (unbound.length === 0) {
    return null;
  }
  return (
    <div
      data-slot="unbound-run-configs"
      className="flex min-w-0 flex-col gap-[8px]">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className="flex min-h-control max-w-full min-w-0 cursor-pointer items-center gap-[10px] self-start rounded-sm text-left text-[13px] text-muted-foreground transition-colors duration-fast ease-standard focus-outline is-hover:text-foreground max-sm:min-h-touch max-sm:text-[15px]"
        onClick={() => setOpen((shown) => !shown)}>
        <Bookmark aria-hidden="true" className="size-[16px] shrink-0" />
        <span className="min-w-0 tabular-nums">
          {unbound.length === 1
            ? '1 saved setup has no project'
            : `${unbound.length} saved setups have no project`}
        </span>
        <FoldChevron open={open} className="size-[14px] text-hint" />
      </button>
      {!open ? null : (
        <SettingsList
          id={listId}
          className="shadow-panel-sm"
          aria-label="Saved setups with no project">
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
                  description="The saved setup is deleted. Chats it started are kept."
                  confirmLabel="Delete"
                  busyLabel="Deleting…"
                  onConfirm={() => onDelete(config.id)}>
                  <Trash2 className="size-[14px]" aria-hidden />
                </ConfirmActionButton>
              </span>
            </SettingsPanelRow>
          ))}
        </SettingsList>
      )}
    </div>
  );
}
