import { ChevronDown, FolderGit2, List, Plus } from 'lucide-react';
import { useState } from 'react';

import type { ProfileColor } from '../../shared/contracts';
import { dropFromDevice, keepOnDevice, keptOnDevice } from '../device-storage';
import {
  BoardMenu,
  type BoardMenuGroup,
  type BoardMenuTrigger,
} from '../tasks/board-menu';
import { WaitsDot } from '../tasks/board-state';
import { FilterButton } from './filter-button';
import { PaletteDot } from './ui/palette-dot';
import { PHONE_TOUCH_TILE_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';
import { useLatestCallback } from './use-latest-callback';
import { useNarrowViewport } from './use-narrow-viewport';

const ALL = '';
const ALL_LABEL = 'All projects';
const OPEN_PAGE = '__open-project-page__';
const NEW_PROJECT = '__new-project__';

/** From how many projects on the list of them can be searched. */
const SEARCHABLE_FROM = 8;

interface Named {
  id: string;
  name: string;
}

/** The project a page's list is narrowed to, remembered on this device under `storageKey`. */
export function useStoredProject(
  storageKey: string,
): [string | null, (projectId: string | null) => void] {
  const [chosen, setChosen] = useState(() => keptOnDevice(storageKey));
  const choose = useLatestCallback(
    (projectId: string | null): void => {
      setChosen(projectId);
      if (projectId === null) {
        dropFromDevice(storageKey);
      } else {
        keepOnDevice(storageKey, projectId);
      }
    },
    [storageKey],
  );
  return [chosen, choose];
}

/** The stored project among those that exist; null shows every project, as does one that is gone. */
export function useProjectChoice<T extends { id: string }>(
  storageKey: string,
  projects: readonly T[] | null,
  /** The project list could not be read. */
  failed = false,
): {
  picked: T | null;
  /** A remembered choice whose project list has not been read yet. */
  pending: boolean;
  /** The project list is unread for a failure: no choice applies, and none can be made. */
  unread: boolean;
  choose: (projectId: string | null) => void;
} {
  const [chosen, choose] = useStoredProject(storageKey);
  return {
    picked: projects?.find((project) => project.id === chosen) ?? null,
    pending: chosen !== null && projects === null && !failed,
    unread: projects === null && failed,
    choose,
  };
}

/** The project a list of the Tasks section shows: the chosen one, or the only one there is. */
export function pickedAmong<T extends { id: string }>(
  projects: readonly T[],
  chosen: string | null,
): T | null {
  return projects.length === 1
    ? projects[0]!
    : (projects.find((project) => project.id === chosen) ?? null);
}

/**
 * Which project a page's list shows, and the menu that chooses it: a panel at
 * the button, a bottom sheet on a phone. A project is named beside its colour,
 * all of them beside a folder. Nothing while there is no project.
 */
export function ProjectFilter<T extends Named>({
  projects,
  picked,
  onChoose,
  colors,
  variant = 'folding',
  hintOf,
  subLabelOf,
  waits,
  actions,
}: {
  /** Null while they load. */
  projects: readonly T[] | null;
  picked: T | null;
  onChoose: (projectId: string | null) => void;
  colors: ReadonlyMap<string, ProfileColor>;
  /**
   * `folding` leaves the glyph alone in a narrow header, `named` always says
   * the project and shrinks, and a phone draws `named` as the page's title.
   */
  variant?: 'folding' | 'named';
  /** Words at the end of a project's row: what waits there. */
  hintOf?: (project: T) => string | undefined;
  subLabelOf?: (project: T) => string | undefined;
  /** What a dot after the button says: another project than the picked one waits. */
  waits?: string | null;
  actions?: {
    /** Opens the picked project's own page. */
    onOpenProject?: (projectId: string) => void;
    onNewProject?: () => void;
  };
}): React.JSX.Element | null {
  const phone = useNarrowViewport();
  if (projects !== null && projects.length === 0) {
    return null;
  }
  const dotOf = (id: string): React.ReactNode => {
    const color = colors.get(id);
    return color === undefined ? undefined : (
      <PaletteDot color={color} size="sm" />
    );
  };
  const { onOpenProject, onNewProject } = actions ?? {};
  const groups: BoardMenuGroup[] = [
    {
      items: [
        ...(projects?.length === 1 && variant === 'named'
          ? []
          : [
              {
                value: ALL,
                label: ALL_LABEL,
                icon: <List aria-hidden className="size-[14px]" />,
                checked: picked === null,
              },
            ]),
        ...(projects ?? []).map((project) => ({
          value: project.id,
          label: project.name,
          wrap: true,
          icon: dotOf(project.id),
          subLabel: subLabelOf?.(project),
          hint: hintOf?.(project),
          checked: project.id === picked?.id,
        })),
      ],
    },
    {
      items: [
        ...(picked === null || onOpenProject === undefined
          ? []
          : [
              {
                value: OPEN_PAGE,
                label: `Open ${picked.name}`,
                icon: <FolderGit2 className="size-[14px]" aria-hidden />,
                action: true,
              },
            ]),
        ...(onNewProject === undefined
          ? []
          : [
              {
                value: NEW_PROJECT,
                label: 'New project…',
                icon: <Plus className="size-[14px]" aria-hidden />,
                action: true,
              },
            ]),
      ],
    },
  ].filter((group) => group.items.length > 0);
  const words = picked?.name ?? ALL_LABEL;
  const dot = picked === null ? undefined : dotOf(picked.id);
  const folder = (
    <FolderGit2 className="size-[14px] max-sm:size-[18px]" aria-hidden />
  );
  const waitsDot =
    waits === undefined || waits === null ? null : (
      <WaitsDot label={waits} className="mr-[4px] ml-[2px]" />
    );
  const trigger = (props: BoardMenuTrigger): React.ReactNode => {
    const { 'aria-expanded': open, ...rest } = props;
    if (variant === 'named') {
      return phone ? (
        <button
          {...props}
          type="button"
          aria-label={`Project: ${words}`}
          className="flex h-touch min-w-0 cursor-pointer items-center gap-[8px] rounded-control px-[8px] text-[19px] font-semibold focus-outline">
          {dot}
          <span className="min-w-0 truncate">{words}</span>
          <ChevronDown className="size-[14px] shrink-0 text-hint" aria-hidden />
        </button>
      ) : (
        <FilterButton
          {...rest}
          open={open}
          label="Project"
          glyph={dot ?? folder}
          words={words}
          narrowed={false}
          title={words}
          className="min-w-[112px] shrink"
          wordsClassName="max-w-[200px]"
        />
      );
    }
    return phone ? (
      <FilterButton
        {...rest}
        open={open}
        label={picked === null ? 'Project' : `Project: ${picked.name}`}
        glyph={folder}
        words={null}
        narrowed={picked !== null}
        className={PHONE_TOUCH_TILE_CLASS}
      />
    ) : (
      <FilterButton
        {...rest}
        open={open}
        label="Project"
        glyph={
          <>
            <span className="flex @max-[900px]/page-header:hidden">
              {dot ?? folder}
            </span>
            <span className="relative hidden @max-[900px]/page-header:flex">
              {folder}
              {picked === null ? null : (
                <span
                  data-slot="filter-dot"
                  className="absolute -top-[3px] -right-[3px] size-[7px] rounded-full bg-info ring-2 ring-background"
                />
              )}
            </span>
          </>
        }
        words={words}
        narrowed={false}
        wordsClassName="max-w-[160px] @max-[900px]/page-header:sr-only"
      />
    );
  };
  return (
    <span
      data-slot="project-filter"
      className={cn(
        'inline-flex min-w-0 items-center',
        variant === 'named' && 'shrink-[100]',
        variant === 'named' &&
          !phone &&
          (waitsDot === null ? 'min-w-[112px]' : 'min-w-[125px]'),
      )}>
      <BoardMenu
        label={variant === 'named' ? 'Projects' : 'Project'}
        align={phone ? 'start' : 'end'}
        {...((projects?.length ?? 0) < SEARCHABLE_FROM
          ? {}
          : { search: 'Find a project' })}
        groups={groups}
        onSelect={(value) => {
          if (value === NEW_PROJECT) {
            onNewProject?.();
          } else if (value === OPEN_PAGE) {
            if (picked !== null) {
              onOpenProject?.(picked.id);
            }
          } else {
            onChoose(value === ALL ? null : value);
          }
        }}
        trigger={trigger}
      />
      {waitsDot}
    </span>
  );
}
