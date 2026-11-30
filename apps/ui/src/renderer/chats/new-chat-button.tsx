import {
  Bookmark,
  ChevronDown,
  Plus,
  SlidersHorizontal,
  SquarePen,
} from 'lucide-react';
import * as React from 'react';

import type { RunConfig } from '../../shared/contracts';
import { Menu } from '../components/ui/menu';
import type { ProjectRef } from '../projects/use-projects';
import { teamSlugOf } from './composer-values';
import { shortenPath } from './directory-select';
import { groupRunConfigsByProject } from './run-config';

/**
 * The two rows that are commands rather than configurations. Prefixed so they
 * cannot collide with a configuration id, which is a UUID and holds no colon.
 */
const NEW_CONFIG = 'action:new-configuration';
const MANAGE_CONFIGS = 'action:manage-configurations';

/**
 * The list header's new-chat split button: the left half starts a new thread,
 * the arrow opens the saved configurations grouped by project, with New
 * configuration… and Manage configurations… after them.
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
  const groups = React.useMemo(() => {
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
    if (configs.length === 0) {
      return [commands];
    }
    return [
      ...groupRunConfigsByProject(configs, projects).map((group) => ({
        label: group.project?.name ?? 'No project',
        items: group.configs.map((config) => ({
          value: config.id,
          label: config.name,
          icon: <Bookmark />,
          hint: teamSlugOf(config.target) ?? config.target,
          title: `${config.name} · ${shortenPath(config.cwd)}`,
        })),
      })),
      commands,
    ];
  }, [configs, projects]);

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
        className="flex h-full cursor-pointer items-center rounded-l-control pr-[1px] pl-[7px] transition-colors duration-fast ease-standard focus-outline is-hover:bg-secondary">
        <SquarePen aria-hidden="true" className="size-[15px] shrink-0" />
      </button>
      <button
        ref={triggerRef}
        type="button"
        data-menu-trigger
        aria-label="Saved configurations"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Saved configurations"
        onClick={() => setOpen((current) => !current)}
        className="flex h-full cursor-pointer items-center rounded-r-control pr-[3px] pl-[1px] transition-colors duration-fast ease-standard focus-outline is-hover:bg-secondary">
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
          if (value === NEW_CONFIG) {
            onCreate();
            return;
          }
          if (value === MANAGE_CONFIGS) {
            onManage();
            return;
          }
          const chosen = configs.find((config) => config.id === value);
          if (chosen) {
            onApply(chosen);
          }
        }}
        onClose={() => setOpen(false)}
      />
    </span>
  );
}
