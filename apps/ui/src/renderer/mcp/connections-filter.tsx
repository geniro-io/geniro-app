import { Activity } from 'lucide-react';
import { useRef, useState } from 'react';

import { PanelChoices, usePanelPages } from '../components/display-panel';
import { FilterButton } from '../components/filter-button';
import type { FilterChip } from '../components/filter-strip';
import { Button } from '../components/ui/button';
import { PHONE_TOUCH_TILE_CLASS } from '../components/ui/touch-reach';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import {
  BoardPanel,
  PanelGroup,
  PanelRow,
  PanelRows,
} from '../tasks/board-panel';
import {
  ALL_CONNECTIONS,
  type ConnectionsNarrowing,
  type ConnectionState,
} from './mcp-groups';

const ANY = 'any';
const STATES: Readonly<Record<ConnectionState | typeof ANY, string>> = {
  any: 'Any',
  needs: 'Needs you',
  on: 'On',
  off: 'Off',
};

/** Each condition of the filter, with the press that takes it away. */
export function connectionChips(
  { state }: ConnectionsNarrowing,
  onFilter: (filter: ConnectionsNarrowing) => void,
): FilterChip[] {
  return state === null
    ? []
    : [
        {
          key: 'state',
          label: 'State',
          value: STATES[state],
          onRemove: () => onFilter(ALL_CONNECTIONS),
        },
      ];
}

interface ConnectionsFilterProps {
  filter: ConnectionsNarrowing;
  onFilter: (filter: ConnectionsNarrowing) => void;
}

/** The button that narrows the connections, and its panel. It never changes what a switch is for: the project beside it does. */
export function ConnectionsFilter(
  props: ConnectionsFilterProps,
): React.JSX.Element {
  const phone = useNarrowViewport();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  return (
    <>
      <FilterButton
        ref={triggerRef}
        label="Filter"
        words={phone ? null : 'All MCP servers'}
        narrowed={props.filter.state !== null}
        open={open}
        data-menu-trigger
        aria-haspopup="dialog"
        wordsClassName="@max-[900px]/page-header:sr-only"
        className={phone ? PHONE_TOUCH_TILE_CLASS : undefined}
        onClick={() => setOpen((current) => !current)}
      />
      <BoardPanel
        open={open}
        onClose={() => setOpen(false)}
        triggerRef={triggerRef}
        label="Filter">
        <ConnectionsFilterPanel {...props} />
      </BoardPanel>
    </>
  );
}

function ConnectionsFilterPanel({
  filter: { state },
  onFilter,
}: ConnectionsFilterProps): React.JSX.Element {
  const { page, open, back, rootRef } = usePanelPages<'state'>();
  if (page === 'state') {
    return (
      <PanelChoices
        title="State"
        names={STATES}
        value={state ?? ANY}
        onBack={back}
        onPick={(next) => {
          onFilter({ state: next === ANY ? null : next });
          back();
        }}
      />
    );
  }
  return (
    <div ref={rootRef}>
      <PanelRows label="Filter">
        <PanelGroup label="Only">
          <PanelRow
            icon={<Activity />}
            label="State"
            data-panel-row="state"
            value={STATES[state ?? ANY]}
            opens
            onPress={() => open('state')}
          />
          <div className="px-[2px] py-[2px] max-sm:px-[4px]">
            <Button
              variant="ghost"
              className="max-sm:text-[15px]"
              disabled={state === null}
              onClick={() => onFilter(ALL_CONNECTIONS)}>
              Clear
            </Button>
          </div>
        </PanelGroup>
      </PanelRows>
    </div>
  );
}
