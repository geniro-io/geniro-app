import { ChevronDown, RadioTower } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { useChangeChat } from '../chats/use-change-chat';
import type { WhereProject } from '../chats/where-pill';
import { ActionMenu } from '../components/action-menu';
import { type LiveValue, useLiveValueFact } from '../components/live-value';
import { Menu, type MenuItem } from '../components/ui/menu';
import { PaletteDot } from '../components/ui/palette-dot';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import type { DaemonApis } from '../daemon-api';
import type { InboxView } from './inbox-store';

const ALL_PROJECTS = 'all';
const ALL_PROJECTS_LABEL = 'All projects';

function ProjectDot({
  color,
}: {
  color: WhereProject['color'];
}): React.JSX.Element {
  return color === undefined ? (
    <span className="size-2 shrink-0 rounded-full bg-muted-foreground" />
  ) : (
    <PaletteDot color={color} size="sm" />
  );
}

/**
 * Whose threads the chat runs, in the header of the manager's chat and of a
 * project's own: all of them, or that project's. A project opens its own chat,
 * the newest one not archived, or the setup of a first one.
 */
export function ManagerProjects({
  apis,
  view,
  projects,
  current = null,
  active,
  onOpenAll,
  onOpenThread,
}: {
  apis: DaemonApis;
  view: LiveValue<InboxView>;
  projects: readonly WhereProject[];
  /** The project whose own chat this is; null in the manager's. */
  current?: string | null;
  /** False while another thread is on show: an answer still out opens nothing. */
  active: boolean;
  /** Back to the manager's chat, from a project's. */
  onOpenAll?: () => void;
  onOpenThread: (runId: string) => void;
}): React.JSX.Element {
  const shown = projects.find(({ id }) => id === current);
  const label =
    current === null ? ALL_PROJECTS_LABEL : (shown?.name ?? 'Project');
  const value = current === null ? ALL_PROJECTS : `project:${current}`;
  const waits = useLiveValueFact(view, (inbox) => inbox.projectWaits);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(
    null,
  );
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const phone = useNarrowViewport();
  const { openLatest, opening, dialogs } = useChangeChat({
    apis,
    title: 'Project chat',
    subject:
      picked === null
        ? null
        : {
            key: `project:${picked.id}`,
            name: picked.name,
            list: async () =>
              (await apis.projects.listProjectChats({ projectId: picked.id }))
                .chats,
            start: (startProjectChatDto) =>
              apis.projects.startProjectChat({
                projectId: picked.id,
                startProjectChatDto,
              }),
            reopen: (runId) =>
              apis.projects.reopenProjectChat({ projectId: picked.id, runId }),
          },
    active,
    onOpenThread,
  });
  useEffect(() => {
    if (picked !== null) {
      void openLatest();
    }
    // Once per pick: `openLatest` is a new function whenever the subject is.
  }, [picked]);

  const items: MenuItem[] = [
    {
      value: ALL_PROJECTS,
      label: ALL_PROJECTS_LABEL,
      icon: <RadioTower />,
    },
    ...projects.map((project) => {
      const waiting = waits[project.id] ?? 0;
      return {
        value: `project:${project.id}`,
        label: project.name,
        icon: <ProjectDot color={project.color} />,
        ...(waiting === 0
          ? {}
          : { hint: `${waiting} ${waiting === 1 ? 'needs' : 'need'} you` }),
      };
    }),
  ];
  const choose = (chosen: string): void => {
    setOpen(false);
    if (chosen === value) {
      return;
    }
    if (chosen === ALL_PROJECTS) {
      onOpenAll?.();
      return;
    }
    const project = projects.find(({ id }) => `project:${id}` === chosen);
    if (project !== undefined) {
      setPicked({ id: project.id, name: project.name });
    }
  };

  return (
    <span className="relative inline-flex min-w-0">
      <button
        ref={triggerRef}
        type="button"
        data-slot="manager-projects"
        data-menu-trigger
        aria-haspopup={phone ? 'menu' : 'listbox'}
        aria-expanded={open}
        aria-busy={opening || undefined}
        aria-label={`Projects: ${label}`}
        title="Open a project’s own chat"
        className={cn(
          PHONE_TOUCH_REACH_CLASS,
          'inline-flex min-w-0 cursor-pointer items-center gap-[6px] rounded-sm text-[12px] whitespace-nowrap text-muted-foreground max-sm:text-[13px] transition-colors duration-fast focus-outline is-hover:text-foreground max-sm:gap-[3px]',
        )}
        onClick={() => setOpen((wasOpen) => !wasOpen)}>
        <span aria-hidden="true" className="inline-flex shrink-0 max-sm:hidden">
          <ProjectDot color={shown?.color} />
        </span>
        <span className="max-w-[160px] min-w-0 truncate">{label}</span>
        <ChevronDown aria-hidden="true" className="size-[12px] shrink-0" />
      </button>
      {phone ? (
        <ActionMenu
          open={open}
          title="Projects"
          triggerRef={triggerRef}
          groups={[
            {
              items: items.map((item) => ({
                ...item,
                icon: (
                  <span className="flex w-[18px] shrink-0 items-center justify-center">
                    {item.icon}
                  </span>
                ),
                checked: item.value === value,
              })),
            },
          ]}
          onSelect={choose}
          onClose={() => setOpen(false)}
        />
      ) : (
        <Menu
          open={open}
          side="bottom"
          align="end"
          anchor="viewport"
          triggerRef={triggerRef}
          value={value}
          groups={[{ items }]}
          onSelect={choose}
          onClose={() => setOpen(false)}
        />
      )}
      {dialogs}
    </span>
  );
}
