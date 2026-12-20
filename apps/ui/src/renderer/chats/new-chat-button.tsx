import { ChevronDown, Plus, SlidersHorizontal, SquarePen } from 'lucide-react';
import * as React from 'react';

import type { RunConfig } from '../../shared/contracts';
import { Menu, type MenuGroup } from '../components/ui/menu';
import {
  PHONE_TOUCH_REACH_TALL_CLASS,
  PHONE_TOUCH_TILE_CLASS,
} from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import type { ProjectRef } from '../projects/use-projects';
import { runConfigMenuGroups } from './run-config-picker';

/**
 * The two rows that are commands rather than configurations. Prefixed so they
 * cannot collide with a configuration id, which is a UUID and holds no colon.
 */
const NEW_CONFIG = 'action:new-configuration';
const MANAGE_CONFIGS = 'action:manage-configurations';

export interface SavedConfigurationActions {
  onApply: (config: RunConfig) => void;
  onCreate: () => void;
  onManage: () => void;
}

/** The saved configurations grouped by project, then New configuration… and Manage configurations…. */
export function savedConfigurationGroups(
  configs: readonly RunConfig[],
  projects: readonly ProjectRef[],
): MenuGroup[] {
  const commands = {
    items: [
      {
        value: NEW_CONFIG,
        label: 'New configuration…',
        icon: <Plus />,
        action: true,
      },
      ...(configs.length > 0
        ? [
            {
              value: MANAGE_CONFIGS,
              label: 'Manage configurations…',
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
 * the arrow opens the saved configurations grouped by project, with New
 * configuration… and Manage configurations… after them. On a phone it is the
 * new-chat tile alone: the saved configurations are on the new-chat page and
 * in the list's ⋯ sheet.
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
      className="relative ml-[4px] inline-flex h-[28px] shrink-0 items-center rounded-control bg-accent text-foreground max-sm:h-touch">
      <button
        type="button"
        aria-label="New chat"
        title="New chat"
        onClick={() => {
          setOpen(false);
          onNewChat();
        }}
        className={cn(
          'flex h-full cursor-pointer items-center rounded-l-control pr-[1px] pl-[7px] transition-colors duration-fast ease-standard focus-outline is-hover:bg-secondary is-active:bg-foreground/[0.12] max-sm:justify-center max-sm:rounded-control max-sm:p-0',
          PHONE_TOUCH_TILE_CLASS,
        )}>
        <SquarePen aria-hidden="true" className="size-[15px] shrink-0" />
      </button>
      <button
        ref={triggerRef}
        type="button"
        data-menu-trigger
        aria-label="Saved configurations"
        data-tour="new-chat-menu"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Saved configurations"
        onClick={() => setOpen((current) => !current)}
        className={cn(
          'flex h-full cursor-pointer items-center rounded-r-control pr-[3px] pl-[1px] transition-colors duration-fast ease-standard focus-outline is-hover:bg-secondary is-active:bg-foreground/[0.12] max-sm:hidden',
          PHONE_TOUCH_REACH_TALL_CLASS,
        )}>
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
