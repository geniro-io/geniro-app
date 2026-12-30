import {
  ArrowDownWideNarrow,
  ChevronDown,
  Group,
  NotebookPen,
  PictureInPicture2,
  Rows3,
  SlidersHorizontal,
  SquareKanban,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

import { Button } from '../components/ui/button';
import { SegmentedControl } from '../components/ui/segmented-control';
import { Switch } from '../components/ui/switch';
import { cn } from '../components/ui/utils';
import {
  type BoardDisplay,
  type BoardLayout,
  type CardProperty,
  DEFAULT_ALL_DISPLAY,
  DEFAULT_DISPLAY,
  GROUPINGS,
  isDefaultDisplay,
  ORDERINGS,
  orderingsOf,
  PROPERTIES,
} from './board-display';
import {
  BoardPanel,
  PanelControlRow,
  PanelGroup,
  PanelPage,
  PanelRow,
  PanelRows,
} from './board-panel';

export interface DisplayButtonProps {
  display: BoardDisplay;
  onDisplay: (next: Partial<BoardDisplay>) => void;
  /** A phone has the list alone. */
  listOnly: boolean;
  /** Every project is listed: no order by hand. */
  allProjects?: boolean;
  /** A task opens in a popup instead of as a page. */
  popup: boolean;
  onPopup: (popup: boolean) => void;
  onOpenInstructions: () => void;
}

type Page = 'root' | 'grouping' | 'ordering';

/** How the tasks are drawn: a list or a board, their groups, their order and what a row says. */
export function DisplayButton(props: DisplayButtonProps): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="bar-label"
        data-menu-trigger
        data-slot="display-button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Display"
        className={cn(
          'text-foreground max-sm:text-[15px]',
          open && 'bg-accent',
        )}
        onClick={() => setOpen((current) => !current)}>
        <SlidersHorizontal
          className="size-[14px] max-sm:size-[17px]"
          aria-hidden
        />
        <span className="@max-[700px]/page-header:hidden max-sm:hidden">
          Display
        </span>
        <ChevronDown
          className="size-[12px] text-hint @max-[700px]/page-header:hidden max-sm:hidden"
          aria-hidden
        />
      </Button>
      <BoardPanel
        open={open}
        onClose={() => setOpen(false)}
        triggerRef={triggerRef}
        label="Display">
        <DisplayPanel {...props} onClose={() => setOpen(false)} />
      </BoardPanel>
    </>
  );
}

function DisplayPanel({
  display,
  onDisplay,
  listOnly,
  allProjects = false,
  popup,
  onPopup,
  onOpenInstructions,
  onClose,
}: DisplayButtonProps & { onClose: () => void }): React.JSX.Element {
  const popupSwitch = useId();
  const [page, setPage] = useState<Page>('root');
  const root = useRef<HTMLDivElement | null>(null);
  const cameFrom = useRef<Page>('root');
  const board = display.layout === 'board' && !listOnly;
  const open = (next: Page): void => {
    cameFrom.current = next;
    setPage(next);
  };
  const back = (): void => setPage('root');
  useEffect(() => {
    if (page === 'root' && cameFrom.current !== 'root') {
      root.current
        ?.querySelector<HTMLElement>(`[data-panel-row="${cameFrom.current}"]`)
        ?.focus({ preventScroll: true });
      cameFrom.current = 'root';
    }
  }, [page]);

  if (page !== 'root') {
    return page === 'grouping' ? (
      <Choices
        title="Grouping"
        names={GROUPINGS}
        value={display.grouping}
        onBack={back}
        onPick={(grouping) => {
          onDisplay({ grouping });
          back();
        }}
      />
    ) : (
      <Choices
        title="Ordering"
        names={orderingsOf(allProjects)}
        value={display.ordering}
        onBack={back}
        onPick={(ordering) => {
          onDisplay({ ordering });
          back();
        }}
      />
    );
  }
  const standard = allProjects ? DEFAULT_ALL_DISPLAY : DEFAULT_DISPLAY;
  const note = moveNote(display, board, allProjects);
  return (
    <div ref={root}>
      {listOnly ? null : (
        <div className="px-[8px] pt-[8px] pb-[4px]">
          <SegmentedControl<BoardLayout>
            ariaLabel="Show as"
            className="w-full bg-accent/60 [&_button]:flex-1"
            value={display.layout}
            onSelect={(layout) => onDisplay({ layout })}
            options={[
              { id: 'list', label: 'List', icon: <Rows3 aria-hidden /> },
              {
                id: 'board',
                label: 'Board',
                icon: <SquareKanban aria-hidden />,
              },
            ]}
          />
        </div>
      )}
      <PanelRows label="Display">
        <PanelGroup>
          {board ? null : (
            <PanelRow
              icon={<Group />}
              label="Grouping"
              data-panel-row="grouping"
              value={GROUPINGS[display.grouping]}
              opens
              onPress={() => open('grouping')}
            />
          )}
          <PanelRow
            icon={<ArrowDownWideNarrow />}
            label="Ordering"
            data-panel-row="ordering"
            value={ORDERINGS[display.ordering]}
            opens
            onPress={() => open('ordering')}
          />
          {note === null ? null : (
            <p className="px-[9px] pt-[2px] pb-[6px] text-[12px]/[16px] text-hint max-sm:px-[12px] max-sm:text-[13px]/[18px]">
              {note}
            </p>
          )}
        </PanelGroup>
        <PanelGroup label="Display properties">
          <div className="flex flex-wrap gap-[6px] px-[9px] pb-[8px] max-sm:px-[12px]">
            {(Object.keys(PROPERTIES) as CardProperty[])
              .filter(
                (property) =>
                  (board || property !== 'created') &&
                  !(listOnly && property === 'epic'),
              )
              .map((property) => {
                const on = !display.hidden.includes(property);
                return (
                  <button
                    key={property}
                    type="button"
                    aria-pressed={on}
                    onClick={() =>
                      onDisplay({
                        hidden: on
                          ? [...display.hidden, property]
                          : display.hidden.filter((name) => name !== property),
                      })
                    }
                    className={cn(
                      'h-[26px] cursor-pointer rounded-full px-[10px] text-[12.5px] ring-1 transition-colors duration-fast ring-inset focus-outline max-sm:h-touch max-sm:min-w-touch max-sm:px-[13px] max-sm:text-[15px]',
                      on
                        ? 'bg-secondary text-foreground ring-transparent'
                        : 'text-hint ring-border is-hover:text-foreground',
                    )}>
                    {PROPERTIES[property]}
                  </button>
                );
              })}
          </div>
        </PanelGroup>
        <PanelGroup>
          {listOnly ? null : (
            <PanelControlRow
              icon={<PictureInPicture2 />}
              label="Open in a popup"
              htmlFor={popupSwitch}>
              <Switch
                id={popupSwitch}
                checked={popup}
                onCheckedChange={onPopup}
              />
            </PanelControlRow>
          )}
          <PanelRow
            icon={<NotebookPen />}
            label="Task instructions…"
            onPress={() => {
              onClose();
              onOpenInstructions();
            }}
          />
          {isDefaultDisplay(display, standard) ? null : (
            <div className="px-[2px] py-[2px] max-sm:px-[4px]">
              <Button
                variant="ghost"
                className="max-sm:text-[15px]"
                onClick={() =>
                  onDisplay({ ...standard, layout: display.layout })
                }>
                Reset
              </Button>
            </div>
          )}
        </PanelGroup>
      </PanelRows>
    </div>
  );
}

/** Why a task does not stay where it is dropped, while it does not. */
function moveNote(
  { grouping, ordering }: BoardDisplay,
  board: boolean,
  allProjects: boolean,
): string | null {
  if (!board && grouping !== 'status') {
    return 'Tasks are dragged while they are grouped by status. What an agent starts next does not change.';
  }
  if (allProjects) {
    return 'Dragging changes the status only. What an agent starts next follows the manual order of its project.';
  }
  return ordering === 'manual'
    ? null
    : 'Dragging changes the status only. What an agent starts next follows the manual order.';
}

function Choices<T extends string>({
  title,
  names,
  value,
  onBack,
  onPick,
}: {
  title: string;
  names: Readonly<Partial<Record<T, string>>>;
  value: T;
  onBack: () => void;
  onPick: (value: T) => void;
}): React.JSX.Element {
  return (
    <PanelPage title={title} onBack={onBack}>
      <PanelRows label={title}>
        {(Object.keys(names) as T[]).map((name) => (
          <PanelRow
            key={name}
            label={names[name]!}
            checked={name === value}
            onPress={() => onPick(name)}
          />
        ))}
      </PanelRows>
    </PanelPage>
  );
}
