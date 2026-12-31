import {
  ArrowDownWideNarrow,
  Group,
  NotebookPen,
  PictureInPicture2,
  Rows3,
  SquareKanban,
} from 'lucide-react';
import { useId } from 'react';

import {
  DisplayPanelButton,
  PanelChoices,
  PanelProperties,
  usePanelPages,
} from '../components/display-panel';
import { Button } from '../components/ui/button';
import { SegmentedControl } from '../components/ui/segmented-control';
import { Switch } from '../components/ui/switch';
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
  PanelControlRow,
  PanelGroup,
  PanelRow,
  PanelRows,
} from './board-panel';

export interface DisplayButtonProps {
  display: BoardDisplay;
  onDisplay: (next: Partial<BoardDisplay>) => void;
  /** A phone says the layout on the button, opens a task as a page alone and drags none in the list. */
  phone: boolean;
  /** Every project is listed: no order by hand. */
  allProjects?: boolean;
  /** A task opens in a popup instead of as a page. */
  popup: boolean;
  onPopup: (popup: boolean) => void;
  onOpenInstructions: () => void;
}

const LAYOUTS: Readonly<
  Record<BoardLayout, { label: string; icon: React.ReactNode }>
> = {
  list: { label: 'List', icon: <Rows3 aria-hidden /> },
  board: { label: 'Board', icon: <SquareKanban aria-hidden /> },
};

/** How the tasks are drawn: a list or a board, their groups, their order and what a row says. */
export function DisplayButton(props: DisplayButtonProps): React.JSX.Element {
  return (
    <DisplayPanelButton
      {...(props.phone ? { showing: LAYOUTS[props.display.layout] } : {})}>
      {(close) => <DisplayPanel {...props} onClose={close} />}
    </DisplayPanelButton>
  );
}

function DisplayPanel({
  display,
  onDisplay,
  phone,
  allProjects = false,
  popup,
  onPopup,
  onOpenInstructions,
  onClose,
}: DisplayButtonProps & { onClose: () => void }): React.JSX.Element {
  const popupSwitch = useId();
  const { page, open, back, rootRef } = usePanelPages<
    'grouping' | 'ordering'
  >();
  const board = display.layout === 'board';

  if (page !== null) {
    return page === 'grouping' ? (
      <PanelChoices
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
      <PanelChoices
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
  const note = phone && !board ? null : moveNote(display, board, allProjects);
  return (
    <div ref={rootRef}>
      <div className="px-[8px] pt-[8px] pb-[4px]">
        <SegmentedControl<BoardLayout>
          ariaLabel="Show as"
          className="w-full bg-accent/60 max-sm:ring-1 max-sm:ring-border max-sm:ring-inset [&_button]:flex-1"
          value={display.layout}
          onSelect={(layout) => onDisplay({ layout })}
          options={(['list', 'board'] as const).map((id) => ({
            id,
            ...LAYOUTS[id],
          }))}
        />
      </div>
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
        <PanelProperties
          names={propertiesOf(phone && !board)}
          hidden={display.hidden}
          onHidden={(hidden) => onDisplay({ hidden })}
        />
        <PanelGroup>
          {phone ? null : (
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

/** A phone's row has no room for the initiative. */
function propertiesOf(
  phoneRow: boolean,
): Readonly<Partial<Record<CardProperty, string>>> {
  if (!phoneRow) {
    return PROPERTIES;
  }
  const { epic: _, ...rest } = PROPERTIES;
  return rest;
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
