import { ChevronDown, RadioTower } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { useChangeChat } from '../chats/use-change-chat';
import type { WhereProject } from '../chats/where-pill';
import { type LiveValue, useLiveValueFact } from '../components/live-value';
import { Menu } from '../components/ui/menu';
import { PaletteDot } from '../components/ui/palette-dot';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import type { DaemonApis } from '../daemon-api';
import type { InboxView } from './inbox-store';

const ALL_PROJECTS = 'all';
const ALL_PROJECTS_LABEL = 'All projects';

/**
 * Whose threads the manager's chat is about, in its header: all of them. A
 * project opens its own chat, the newest one not archived, or the setup of a
 * first one.
 */
export function ManagerProjects({
  apis,
  view,
  projects,
  active,
  onOpenThread,
}: {
  apis: DaemonApis;
  view: LiveValue<InboxView>;
  projects: readonly WhereProject[];
  /** False while another thread is on show: an answer still out opens nothing. */
  active: boolean;
  onOpenThread: (runId: string) => void;
}): React.JSX.Element {
  const waits = useLiveValueFact(view, (inbox) => inbox.projectWaits);
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<{ id: string; name: string } | null>(
    null,
  );
  const triggerRef = useRef<HTMLButtonElement | null>(null);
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

  return (
    <span className="relative inline-flex min-w-0">
      <button
        ref={triggerRef}
        type="button"
        data-slot="manager-projects"
        data-menu-trigger
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-busy={opening || undefined}
        aria-label={`Projects: ${ALL_PROJECTS_LABEL}`}
        title="Open a project’s own chat"
        className={cn(
          PHONE_TOUCH_REACH_CLASS,
          'inline-flex min-w-0 cursor-pointer items-center gap-[6px] rounded-sm text-[12px] whitespace-nowrap text-muted-foreground transition-colors duration-fast focus-outline is-hover:text-foreground max-sm:gap-[3px]',
        )}
        onClick={() => setOpen((wasOpen) => !wasOpen)}>
        <span
          aria-hidden="true"
          className="size-2 shrink-0 rounded-full bg-muted-foreground max-sm:hidden"
        />
        <span className="min-w-0 truncate">{ALL_PROJECTS_LABEL}</span>
        <ChevronDown aria-hidden="true" className="size-[12px] shrink-0" />
      </button>
      <Menu
        open={open}
        side="bottom"
        align="end"
        anchor="viewport"
        triggerRef={triggerRef}
        value={ALL_PROJECTS}
        groups={[
          {
            items: [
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
                  icon:
                    project.color === undefined ? (
                      <span className="size-2 shrink-0 rounded-full bg-muted-foreground" />
                    ) : (
                      <PaletteDot color={project.color} size="sm" />
                    ),
                  ...(waiting === 0 ? {} : { hint: `${waiting} waiting` }),
                };
              }),
            ],
          },
        ]}
        onSelect={(value) => {
          setOpen(false);
          const project = projects.find(({ id }) => `project:${id}` === value);
          if (project !== undefined) {
            setPicked({ id: project.id, name: project.name });
          }
        }}
        onClose={() => setOpen(false)}
      />
      {dialogs}
    </span>
  );
}
