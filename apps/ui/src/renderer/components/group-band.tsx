import { FoldChevron } from './ui/fold-chevron';
import { PHONE_TOUCH_REACH_CLASS } from './ui/touch-reach';
import { cn } from './ui/utils';

const BAND_CLASS =
  'flex h-[36px] shrink-0 items-center gap-[8px] rounded-control bg-muted pr-[4px] pl-[12px] max-sm:h-[44px] max-sm:rounded-none max-sm:pr-[10px] max-sm:pl-[16px]';

/** The head of one group of a full-width list: it folds the rows under it and stays in sight while they scroll. */
export function GroupBand({
  open,
  onToggle,
  icon,
  label,
  note,
  action,
}: {
  open: boolean;
  /** Absent while the rows under it stay in sight whatever was folded. */
  onToggle?: () => void;
  icon?: React.ReactNode;
  label: string;
  /** Muted words after the label: how many there are. */
  note?: React.ReactNode;
  /** A control at the band's end. */
  action?: React.ReactNode;
}): React.JSX.Element {
  return (
    <header
      data-slot="group-band"
      className={cn(BAND_CLASS, 'sticky top-0 z-[2]')}>
      <button
        type="button"
        aria-expanded={open}
        disabled={onToggle === undefined}
        onClick={onToggle}
        className={cn(
          'flex h-[28px] min-w-0 cursor-pointer disabled:cursor-default items-center gap-[8px] rounded-md pr-[4px] text-[13px] font-medium focus-outline max-sm:text-[15px]',
          PHONE_TOUCH_REACH_CLASS,
        )}>
        <FoldChevron
          open={open}
          className={cn(
            'size-[14px] text-hint',
            onToggle === undefined && 'invisible',
          )}
        />
        {icon}
        <span title={label} className="min-w-0 truncate">
          {label}
        </span>
        {note === undefined ? null : (
          <span className="shrink-0 font-normal text-hint tabular-nums">
            {note}
          </span>
        )}
      </button>
      {action}
    </header>
  );
}

/** A band's place while its list is read. */
export function GroupBandSkeleton({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return <div className={BAND_CLASS}>{children}</div>;
}
