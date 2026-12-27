import { ChevronDown, Plus, SlidersHorizontal, SquarePen } from 'lucide-react';
import * as React from 'react';

import type { RunConfig } from '../../shared/contracts';
import { Menu, type MenuGroup } from '../components/ui/menu';
import type { ProjectRef } from '../projects/use-projects';
import { runConfigMenuGroups } from './run-config-picker';

/**
 * The two rows that are commands rather than configurations. Prefixed so they
 * cannot collide with a configuration id, which is a UUID and holds no colon.
 */
const NEW_CONFIG = 'action:new-configuration';
/** The practice points at this row by its label. */
export const NEW_SETUP_LABEL = 'New setup…';
const MANAGE_CONFIGS = 'action:manage-configurations';

export interface SavedConfigurationActions {
  onApply: (config: RunConfig) => void;
  onCreate: () => void;
  onManage: () => void;
}

/** The saved setups grouped by project, then the two rows that make and manage them. */
export function savedConfigurationGroups(
  configs: readonly RunConfig[],
  projects: readonly ProjectRef[],
): MenuGroup[] {
  const commands = {
    items: [
      {
        value: NEW_CONFIG,
        label: NEW_SETUP_LABEL,
        icon: <Plus />,
        action: true,
      },
      ...(configs.length > 0
        ? [
            {
              value: MANAGE_CONFIGS,
              label: 'All saved setups…',
              icon: <SlidersHorizontal />,
              action: true,
            },
          ]
        : []),
    ],
  };
  return configs.length === 0
    ? [commands]
    : [...runConfigMenuGroups(configs, projects), commands];
}

/** Runs a pick from {@link savedConfigurationGroups}. */
export function pickSavedConfiguration(
  value: string,
  configs: readonly RunConfig[],
  actions: SavedConfigurationActions,
): void {
  if (value === NEW_CONFIG) {
    actions.onCreate();
    return;
  }
  if (value === MANAGE_CONFIGS) {
    actions.onManage();
    return;
  }
  const chosen = configs.find((config) => config.id === value);
  if (chosen !== undefined) {
    actions.onApply(chosen);
  }
}

/**
 * The list header's new-chat split button: the left half starts a new thread,
 * the arrow opens the saved setups grouped by project. A phone's list has the
 * New chat pill instead, and its setups in the list's menu.
 */
export function NewChatButton({
  configs,
  projects,
  onNewChat,
  onApply,
  onCreate,
  onManage,
}: {
  configs: readonly RunConfig[];
  /** The projects the configurations are grouped under, in the menu. */
  projects: readonly ProjectRef[];
  /** Plain click: the ordinary new thread, with no question attached. */
  onNewChat: () => void;
  onApply: (config: RunConfig) => void;
  onCreate: () => void;
  onManage: () => void;
}): React.JSX.Element {
  const [open, setOpen] = React.useState(false);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const groups = React.useMemo(
    () => savedConfigurationGroups(configs, projects),
    [configs, projects],
  );

  return (
    <span
      data-slot="new-chat-button"
      className="relative ml-[4px] inline-flex h-[28px] shrink-0 items-center rounded-control bg-accent text-foreground">
      <button
        type="button"
        aria-label="New chat"
        title="New chat"
        onClick={() => {
          setOpen(false);
          onNewChat();
        }}
        className="flex h-full cursor-pointer items-center rounded-l-control pr-[1px] pl-[7px] transition-colors duration-fast ease-standard focus-outline is-hover:bg-secondary is-active:bg-foreground/[0.12]">
        <SquarePen aria-hidden="true" className="size-[15px] shrink-0" />
      </button>
      <button
        ref={triggerRef}
        type="button"
        data-menu-trigger
        aria-label="Saved setups"
        data-tour="new-chat-menu"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Saved setups"
        onClick={() => setOpen((current) => !current)}
        className="flex h-full cursor-pointer items-center rounded-r-control pr-[3px] pl-[1px] transition-colors duration-fast ease-standard focus-outline is-hover:bg-secondary is-active:bg-foreground/[0.12]">
        <ChevronDown aria-hidden="true" className="size-[12px] shrink-0" />
      </button>
      <Menu
        open={open}
        groups={groups}
        side="bottom"
        align="end"
        anchor="viewport"
        triggerRef={triggerRef}
        onSelect={(value) => {
          pickSavedConfiguration(value, configs, {
            onApply,
            onCreate,
            onManage,
          });
        }}
        onClose={() => setOpen(false)}
      />
    </span>
  );
}
