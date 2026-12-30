import { useState } from 'react';

import { BottomSheet, BottomSheetOptions } from '../components/ui/bottom-sheet';
import { Chip, ChipChevron } from '../components/ui/chip';
import { SegmentedControl } from '../components/ui/segmented-control';
import { PHONE_TOUCH_REACH_CLASS } from '../components/ui/touch-reach';
import { cn } from '../components/ui/utils';
import {
  TABLET_MAX_WIDTH_PX,
  useNarrowViewport,
} from '../components/use-narrow-viewport';
import { STATS_PERIODS, type StatsPeriodId } from './use-stats';

/** The period the figures of a page cover; a phone picks it in a sheet. */
export function PeriodControl({
  period,
  onSelect,
  periods,
  compact = false,
}: {
  period: StatsPeriodId;
  onSelect: (period: StatsPeriodId) => void;
  /** Those the page offers; every one when left out. */
  periods?: readonly StatsPeriodId[];
  /** Short names, for a header a side panel narrows. */
  compact?: boolean;
}): React.JSX.Element {
  const phone = useNarrowViewport();
  const narrow = useNarrowViewport(TABLET_MAX_WIDTH_PX);
  const offered =
    periods === undefined
      ? STATS_PERIODS
      : STATS_PERIODS.filter((entry) => periods.includes(entry.id));
  if (phone) {
    return <PeriodChip period={period} offered={offered} onSelect={onSelect} />;
  }
  return (
    <SegmentedControl
      ariaLabel="Period"
      options={offered.map((entry) => ({
        id: entry.id,
        label:
          narrow || compact || entry.id === 'all' ? entry.short : entry.label,
      }))}
      value={period}
      onSelect={onSelect}
    />
  );
}

function PeriodChip({
  period,
  offered,
  onSelect,
}: {
  period: StatsPeriodId;
  offered: readonly (typeof STATS_PERIODS)[number][];
  onSelect: (period: StatsPeriodId) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const label = STATS_PERIODS.find((entry) => entry.id === period)!.label;
  return (
    <>
      <Chip asChild interactive look="h" tone="active">
        <button
          type="button"
          aria-label="Period"
          aria-haspopup="dialog"
          className={cn(
            PHONE_TOUCH_REACH_CLASS,
            'h-[30px] rounded-[15px] px-[12px] text-[13.5px] max-sm:text-[13.5px]',
          )}
          onClick={() => setOpen(true)}>
          {label}
          <ChipChevron />
        </button>
      </Chip>
      <BottomSheet open={open} onClose={() => setOpen(false)} title="Period">
        <BottomSheetOptions
          options={offered.map((entry) => ({
            value: entry.id,
            label: entry.label,
          }))}
          value={period}
          onSelect={(value) => {
            onSelect(value as StatsPeriodId);
            setOpen(false);
          }}
        />
      </BottomSheet>
    </>
  );
}
