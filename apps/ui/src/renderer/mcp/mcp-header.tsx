import { Ellipsis, Import, Plus, RefreshCw, Search } from 'lucide-react';

import type { ProfileColor } from '../../shared/contracts';
import { FilterButton } from '../components/filter-button';
import type { LiveValue } from '../components/live-value';
import { SearchField } from '../components/search-panel';
import { Button } from '../components/ui/button';
import { PHONE_TOUCH_TILE_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import { ON_YOUR_MAC } from '../remote/on-your-mac';
import { BoardMenu, type BoardMenuGroup } from '../tasks/board-menu';
import { ProjectDot } from '../teams/project-mark';

const ALL = 'all';
const PROJECT = 'project:';

const ICON_BUTTON_CLASS = cn(
  'text-foreground max-sm:rounded-full',
  PHONE_TOUCH_TILE_CLASS,
);

export interface FilterProject {
  id: string;
  name: string;
  color: ProfileColor | undefined;
  /** How many connections its chats are given. */
  gets: number;
}

/** What the page narrows to: every connection, or what one project gets. */
function ConnectionsFilter({
  total,
  projects,
  picked,
  onPick,
}: {
  total: number;
  projects: readonly FilterProject[];
  picked: string | null;
  onPick: (projectId: string | null) => void;
}): React.JSX.Element {
  const groups: BoardMenuGroup[] = [
    {
      items: [
        {
          value: ALL,
          label: 'All connections',
          hint: String(total),
          checked: picked === null,
        },
      ],
    },
    {
      label: 'What one project gets',
      items: projects.map((project) => ({
        value: `${PROJECT}${project.id}`,
        label: project.name,
        icon: <ProjectDot color={project.color} />,
        hint: String(project.gets),
        checked: project.id === picked,
        wrap: true,
      })),
    },
  ];
  return (
    <BoardMenu
      label="Show"
      groups={groups}
      onSelect={(value) =>
        onPick(value === ALL ? null : value.slice(PROJECT.length))
      }
      trigger={(props) => (
        <FilterButton
          {...props}
          open={props['aria-expanded']}
          label="Filter connections"
          title="Filter connections"
          words={null}
          narrowed={picked !== null}
          className={ICON_BUTTON_CLASS}
        />
      )}
    />
  );
}

/** The header's right side: search, the filter, Add and what is done to the whole list. */
export function ConnectionsHeaderActions({
  search,
  filter,
  remote,
  onAdd,
  onBringIn,
  onCheckAll,
}: {
  /** Absent while the list is short enough to read at a glance. */
  search: {
    query: LiveValue<string>;
    /** A field in the header; a narrow window opens it under the header instead. */
    inHeader: boolean;
    open: boolean;
    onToggle: () => void;
  } | null;
  /** Absent with no project to narrow to. */
  filter: React.ComponentProps<typeof ConnectionsFilter> | null;
  remote: boolean;
  onAdd: (() => void) | undefined;
  onBringIn: (() => void) | undefined;
  /** Absent with nothing to check. */
  onCheckAll: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <div className="flex items-center gap-[8px] max-sm:gap-[4px]">
      {search === null ? null : search.inHeader ? (
        <SearchField
          query={search.query}
          label="Search connections"
          placeholder="Search connections"
          clearable
          className="w-[220px] min-w-0"
          inputClassName="h-control"
        />
      ) : (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Search connections"
          title="Search connections"
          aria-pressed={search.open}
          className={ICON_BUTTON_CLASS}
          onClick={search.onToggle}>
          <Search
            aria-hidden="true"
            className="size-[14px] max-sm:size-[20px]"
          />
        </Button>
      )}
      {filter === null ? null : <ConnectionsFilter {...filter} />}
      {remote ? null : (
        <Button
          type="button"
          title="Add a connection"
          disabled={onAdd === undefined}
          onClick={onAdd}>
          <Plus aria-hidden="true" />
          Add
        </Button>
      )}
      <BoardMenu
        label="Connections"
        groups={[
          {
            items: [
              {
                value: 'bring-in',
                label: 'Bring in from your agent apps…',
                hint: remote ? ON_YOUR_MAC : undefined,
                icon: <Import aria-hidden="true" className="size-[16px]" />,
                disabled: onBringIn === undefined,
              },
              {
                value: 'check',
                label: 'Check all now',
                icon: <RefreshCw aria-hidden="true" className="size-[16px]" />,
                disabled: onCheckAll === undefined,
              },
            ],
          },
        ]}
        onSelect={(value) =>
          value === 'check' ? onCheckAll?.() : onBringIn?.()
        }
        trigger={(props) => (
          <Button
            {...props}
            type="button"
            variant="ghost"
            size="icon"
            aria-label="More for connections"
            title="More"
            className={ICON_BUTTON_CLASS}>
            <Ellipsis
              aria-hidden="true"
              className="size-[14px] max-sm:size-[20px]"
            />
          </Button>
        )}
      />
    </div>
  );
}
