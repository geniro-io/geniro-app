import { ArrowDownWideNarrow, FolderGit2, Group, Wrench } from 'lucide-react';
import { useId, useRef, useState } from 'react';

import type { ProfileColor } from '../../shared/contracts';
import {
  DisplayPanelButton,
  PanelChoices,
  usePanelPages,
} from '../components/display-panel';
import { FilterButton } from '../components/filter-button';
import { Button } from '../components/ui/button';
import { PALETTE_DOT_CLASS } from '../components/ui/palette';
import { Switch } from '../components/ui/switch';
import { PHONE_TOUCH_TILE_CLASS } from '../components/ui/touch-reach';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import {
  BoardPanel,
  PanelControlRow,
  PanelGroup,
  PanelPage,
  PanelRow,
  PanelRows,
} from '../tasks/board-panel';
import { PickList } from '../tasks/pick-list';
import type { LibraryProject } from './library-bands';
import {
  DEFAULT_TEAMS_VIEW,
  TEAM_GROUPINGS,
  TEAM_ORDERINGS,
  type TeamsView,
} from './use-teams-view';

const NEEDS_SETUP = 'Needs setup';

interface TeamsFilterProps {
  projects: readonly LibraryProject[];
  picked: LibraryProject | null;
  colors: ReadonlyMap<string, ProfileColor>;
  needsSetup: boolean;
  onProject: (projectId: string | null) => void;
  onNeedsSetup: (needsSetup: boolean) => void;
}

/** The button that says which teams are listed, and the panel that narrows them. */
export function TeamsFilter(props: TeamsFilterProps): React.JSX.Element {
  const { picked, needsSetup } = props;
  const phone = useNarrowViewport();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const narrowed = [
    ...(picked === null ? [] : [picked.name]),
    ...(needsSetup ? [NEEDS_SETUP] : []),
  ];
  const words = narrowed.length === 0 ? 'All teams' : narrowed.join(' · ');
  return (
    <>
      <FilterButton
        ref={triggerRef}
        label={phone ? `Filter: ${words}` : 'Filter'}
        words={phone ? null : words}
        narrowed={narrowed.length > 0}
        open={open}
        data-menu-trigger
        aria-haspopup="dialog"
        wordsClassName="max-w-[180px] @max-[900px]/page-header:sr-only"
        className={phone ? PHONE_TOUCH_TILE_CLASS : undefined}
        onClick={() => setOpen((current) => !current)}
      />
      <BoardPanel
        open={open}
        onClose={() => setOpen(false)}
        triggerRef={triggerRef}
        label="Filter">
        <TeamsFilterPanel {...props} />
      </BoardPanel>
    </>
  );
}

function TeamsFilterPanel({
  projects,
  picked,
  colors,
  needsSetup,
  onProject,
  onNeedsSetup,
}: TeamsFilterProps): React.JSX.Element {
  const { page, open, back, rootRef } = usePanelPages<'project'>();
  const setupId = useId();
  if (page === 'project') {
    return (
      <PanelPage title="Project" count={projects.length} onBack={back}>
        <PickList
          label="Project"
          placeholder="Find a project"
          sections={[
            {
              options: projects.map(({ id, name }) => {
                const color = colors.get(id);
                return {
                  value: id,
                  label: name,
                  dot:
                    color === undefined ? 'bg-hint' : PALETTE_DOT_CLASS[color],
                };
              }),
            },
          ]}
          clear={{ label: 'All projects', onClear: () => onProject(null) }}
          value={picked?.id ?? null}
          onChange={onProject}
          onDone={back}
        />
      </PanelPage>
    );
  }
  return (
    <div ref={rootRef}>
      <PanelRows label="Filter">
        <PanelGroup label="Only">
          {projects.length === 0 ? null : (
            <PanelRow
              icon={<FolderGit2 />}
              label="Project"
              data-panel-row="project"
              value={picked?.name ?? 'Any'}
              opens
              onPress={() => open('project')}
            />
          )}
          <PanelControlRow
            icon={<Wrench />}
            label={NEEDS_SETUP}
            htmlFor={setupId}>
            <Switch
              id={setupId}
              checked={needsSetup}
              onCheckedChange={onNeedsSetup}
            />
          </PanelControlRow>
          <div className="px-[2px] py-[2px] max-sm:px-[4px]">
            <Button
              variant="ghost"
              className="max-sm:text-[15px]"
              disabled={picked === null && !needsSetup}
              onClick={() => {
                onProject(null);
                onNeedsSetup(false);
              }}>
              Clear
            </Button>
          </div>
        </PanelGroup>
      </PanelRows>
    </div>
  );
}

interface TeamsDisplayProps {
  view: TeamsView;
  onView: (change: Partial<TeamsView>) => void;
}

/** How the teams are listed: what stands together, and in which order. */
export function TeamsDisplay(props: TeamsDisplayProps): React.JSX.Element {
  return (
    <DisplayPanelButton>
      {() => <TeamsDisplayPanel {...props} />}
    </DisplayPanelButton>
  );
}

function TeamsDisplayPanel({
  view: { grouping, ordering },
  onView,
}: TeamsDisplayProps): React.JSX.Element {
  const { page, open, back, rootRef } = usePanelPages<
    'grouping' | 'ordering'
  >();
  if (page === 'grouping') {
    return (
      <PanelChoices
        title="Grouping"
        names={TEAM_GROUPINGS}
        value={grouping}
        onBack={back}
        onPick={(next) => {
          onView({ grouping: next });
          back();
        }}
      />
    );
  }
  if (page === 'ordering') {
    return (
      <PanelChoices
        title="Ordering"
        names={TEAM_ORDERINGS}
        value={ordering}
        onBack={back}
        onPick={(next) => {
          onView({ ordering: next });
          back();
        }}
      />
    );
  }
  const standard =
    grouping === DEFAULT_TEAMS_VIEW.grouping &&
    ordering === DEFAULT_TEAMS_VIEW.ordering;
  return (
    <div ref={rootRef}>
      <PanelRows label="Display">
        <PanelGroup>
          <PanelRow
            icon={<Group />}
            label="Grouping"
            data-panel-row="grouping"
            value={TEAM_GROUPINGS[grouping]}
            opens
            onPress={() => open('grouping')}
          />
          <PanelRow
            icon={<ArrowDownWideNarrow />}
            label="Ordering"
            data-panel-row="ordering"
            value={TEAM_ORDERINGS[ordering]}
            opens
            onPress={() => open('ordering')}
          />
        </PanelGroup>
        {standard ? null : (
          <PanelGroup>
            <div className="px-[2px] py-[2px] max-sm:px-[4px]">
              <Button
                variant="ghost"
                className="max-sm:text-[15px]"
                onClick={() =>
                  onView({
                    grouping: DEFAULT_TEAMS_VIEW.grouping,
                    ordering: DEFAULT_TEAMS_VIEW.ordering,
                  })
                }>
                Reset
              </Button>
            </div>
          </PanelGroup>
        )}
      </PanelRows>
    </div>
  );
}
