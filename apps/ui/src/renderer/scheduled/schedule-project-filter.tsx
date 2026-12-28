import type { ProfileColor } from '../../shared/contracts';
import { FilterButton } from '../components/filter-button';
import { PaletteDot } from '../components/ui/palette-dot';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import { BoardMenu } from '../tasks/board-menu';
import { WaitsDot } from '../tasks/board-state';
import { SEARCHABLE_FROM } from '../tasks/tasks-nav';

const ALL_PROJECTS = '__all-projects__';
const NEEDS_LOOK = 'A schedule in another project needs a look';

/** The Scheduled list's project filter: a button that says whose schedules are listed. */
export function ScheduleProjectFilter({
  projects,
  colors,
  selected,
  needsLook,
  onSelect,
}: {
  projects: readonly { id: string; name: string }[];
  colors: ReadonlyMap<string, ProfileColor>;
  /** Null lists the schedules of every project. */
  selected: string | null;
  /** The projects holding a schedule that needs the user. */
  needsLook: ReadonlySet<string>;
  onSelect: (projectId: string | null) => void;
}): React.JSX.Element {
  const phone = useNarrowViewport();
  const open = projects.find((project) => project.id === selected) ?? null;
  const word = open?.name ?? 'All projects';
  const hidden =
    selected !== null && [...needsLook].some((id) => id !== selected);
  return (
    <BoardMenu
      label="Projects"
      align={phone ? 'start' : 'end'}
      {...(projects.length < SEARCHABLE_FROM
        ? {}
        : { search: 'Find a project' })}
      groups={[
        {
          items: [
            {
              value: ALL_PROJECTS,
              label: 'All projects',
              checked: selected === null,
            },
            ...projects.map((project) => {
              const dot = colors.get(project.id);
              return {
                value: project.id,
                label: project.name,
                wrap: true,
                icon:
                  dot === undefined ? undefined : (
                    <PaletteDot color={dot} size="sm" />
                  ),
                checked: project.id === selected,
                ...(needsLook.has(project.id) ? { hint: 'Needs a look' } : {}),
              };
            }),
          ],
        },
      ]}
      onSelect={(value) => onSelect(value === ALL_PROJECTS ? null : value)}
      trigger={(props) => (
        <span className="flex min-w-0 items-center gap-[6px]">
          <FilterButton
            {...props}
            label="Show schedules of"
            words={word}
            narrowed={open !== null}
            open={props['aria-expanded']}
            title={word}
            className="max-w-[260px] shrink max-sm:max-w-full"
          />
          {hidden ? <WaitsDot label={NEEDS_LOOK} /> : null}
        </span>
      )}
    />
  );
}
