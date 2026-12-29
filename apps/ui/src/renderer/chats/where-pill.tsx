import { Folder, FolderGit2, GitBranch } from 'lucide-react';
import * as React from 'react';

import type { GitInfo, ProfileColor } from '../../shared/contracts';
import { projectColorsOf } from '../command-center/project-colors';
import { ChipChevron, chipVariants } from '../components/ui/chip';
import { PALETTE_DOT_CLASS } from '../components/ui/palette';
import { cn } from '../components/ui/utils';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import type { ProjectRef } from '../projects/use-projects';
import { macDialogRow } from '../remote/on-your-mac';
import { isGuestDevice } from '../remote/remote-session';
import { branchMenuGroups } from './branch-select';
import { ComposerPanel, type PanelPane } from './composer-panel';
import {
  DIRECTORY_BROWSE,
  directoryMenuGroups,
  folderName,
} from './directory-select';
import { homeRelative } from './home-relative';
import { PROJECT_NONE, projectMenuGroups } from './project-select';

/**
 * A project the where pill can name: its name, and the colour its group wears.
 * A project whose folder has no group takes the app's colour for it (`projectColorsOf`).
 */
export interface WhereProject extends ProjectRef {
  color?: ProfileColor;
}

/**
 * The new-chat composer's "Project · ⎇ branch" chip; on a phone a pill over the box, which leaves the branch to its sheet.
 *
 * It names where the run starts — the project, or the folder when no project
 * applies, and both when the folder is not the project's own — and opens three
 * rows: Project, Folder and Branch, each with its own second level. The levels
 * are the project list, the recent folders with Choose folder…, and the
 * branches; their rows and their behaviour are the ones the standalone pickers
 * have (`ProjectSelect`, `DirectorySelect`, `BranchSelect`).
 */
export function WherePill({
  projects,
  projectId,
  onProjectChange,
  folder,
  recentFolders,
  onChooseFolder,
  onBrowseFolder,
  git,
  onSwitchBranch,
  branchSwitching = false,
  homeFolder = null,
  className,
  defaultOpen = false,
}: {
  projects: readonly WhereProject[];
  /** The project the run starts in, or null for none. */
  projectId: string | null;
  onProjectChange: (projectId: string | null) => void;
  /** The working folder, or null before one is chosen. */
  folder: string | null;
  recentFolders: string[];
  onChooseFolder: (folder: string) => void;
  /** Open the native folder dialog. */
  onBrowseFolder: () => void;
  /** The working folder's git state; the Branch row is offered for a repository. */
  git: GitInfo | null;
  onSwitchBranch: (branch: string) => void;
  branchSwitching?: boolean;
  /** The user's home folder, so recents read `~/…`. */
  homeFolder?: string | null;
  className?: string;
  /** Opens the panel on first render — for a catalog story that shows the menu. */
  defaultOpen?: boolean;
}): React.JSX.Element {
  const [open, setOpen] = React.useState(defaultOpen);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const phone = useNarrowViewport();
  const project = projects.find((entry) => entry.id === projectId) ?? null;
  const colours = React.useMemo(
    () =>
      new Map(
        projectColorsOf(projects).map((entry) => [entry.id, entry.color]),
      ),
    [projects],
  );
  const projectColour =
    project === null ? undefined : (project.color ?? colours.get(project.id));
  const branch = git?.isRepo === true ? (git.branch ?? 'detached HEAD') : null;
  const placeName =
    project?.name ?? (folder === null ? 'Choose a folder' : folderName(folder));
  const formatPath = homeRelative(homeFolder);
  const otherFolder =
    project !== null && folder !== null && folder !== project.folder
      ? folder
      : null;
  const place = [
    placeName,
    ...(otherFolder === null ? [] : [formatPath(otherFolder)]),
    ...(branch === null ? [] : [branch]),
  ].join(' · ');
  const dot = (color: ProfileColor): React.JSX.Element => (
    <span
      aria-hidden="true"
      className={cn(
        'size-[8px] shrink-0 rounded-full',
        PALETTE_DOT_CLASS[color],
      )}
    />
  );

  const onMac = isGuestDevice() ? macDialogRow() : {};
  const panes: PanelPane[] = [
    {
      width: 250,
      sections: [
        {
          items: [
            {
              key: 'project',
              label: 'Project',
              icon: <FolderGit2 />,
              hint: (
                <span className="inline-flex items-center gap-[6px]">
                  {projectColour === undefined ? null : dot(projectColour)}
                  {project?.name ?? 'None'}
                </span>
              ),
              submenu: {
                value: projectId ?? PROJECT_NONE,
                groups: projectMenuGroups(projects, 'None'),
                onSelect: (value) =>
                  onProjectChange(value === PROJECT_NONE ? null : value),
              },
            },
            {
              key: 'folder',
              label: 'Folder',
              icon: <Folder />,
              hint: folder === null ? 'Choose folder…' : folderName(folder),
              submenu: {
                wide: true,
                value: folder ?? undefined,
                groups: directoryMenuGroups({
                  value: folder,
                  recents: recentFolders,
                  browseLabel: 'Choose folder…',
                  icon: <Folder />,
                  formatPath,
                }),
                onSelect: (value) =>
                  value === DIRECTORY_BROWSE
                    ? onBrowseFolder()
                    : onChooseFolder(value),
              },
            },
            ...(git?.isRepo === true
              ? [
                  {
                    key: 'branch',
                    label: 'Branch',
                    icon: <GitBranch />,
                    hint: phone ? (
                      <span className="block max-w-[46vw] text-right wrap-anywhere whitespace-normal text-muted-foreground">
                        {branch}
                      </span>
                    ) : (
                      (branch ?? undefined)
                    ),
                    subLabel: onMac.hint,
                    disabled: branchSwitching || onMac.disabled,
                    submenu: {
                      value: branch ?? undefined,
                      groups: branchMenuGroups(git),
                      searchPlaceholder: 'Search branches…',
                      onSelect: onSwitchBranch,
                    },
                  },
                ]
              : []),
          ],
        },
      ],
    },
  ];

  return (
    <span className={cn('relative inline-flex max-w-full min-w-0', className)}>
      <button
        ref={triggerRef}
        type="button"
        data-slot="where-pill"
        data-menu-trigger
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label="Where new chats run"
        title={`Where new chats run — ${place}`}
        className={cn(
          chipVariants({
            interactive: true,
            look: phone ? 'pill' : 'flat',
            tone: 'active',
          }),
          'max-w-full shrink',
        )}
        onClick={() => setOpen((current) => !current)}>
        {projectColour === undefined ? (
          <Folder className="size-[14px] shrink-0 text-muted-foreground" />
        ) : (
          dot(projectColour)
        )}
        <span
          className={cn(
            'min-w-0 truncate',
            otherFolder !== null && 'max-sm:max-w-[80px]',
          )}>
          {placeName}
        </span>
        {otherFolder === null ? null : (
          <>
            <span className="text-hint">·</span>
            <Folder className="size-[14px] shrink-0 text-muted-foreground" />
            <span className="min-w-0 truncate">{folderName(otherFolder)}</span>
          </>
        )}
        {branch === null || phone ? null : (
          <>
            <span className="text-hint">·</span>
            <GitBranch className="size-[14px] shrink-0 text-muted-foreground" />
            <span className="min-w-0 truncate">{branch}</span>
          </>
        )}
        <ChipChevron />
      </button>
      <ComposerPanel
        open={open}
        onClose={() => setOpen(false)}
        triggerRef={triggerRef}
        label="Where new chats run"
        panes={panes}
      />
    </span>
  );
}
