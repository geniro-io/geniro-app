import { cn } from '../components/ui/utils';
import type { PickFace } from './pick-list';

/** A value of the side column: a glyph and its words on one line, as wide as they are. */
export const SIDE_ROW_CLASS =
  'inline-flex h-[30px] max-w-full min-w-0 items-center justify-start gap-[8px] rounded-control bg-transparent px-[8px] text-left text-[13px] font-normal whitespace-nowrap text-foreground max-sm:h-touch max-sm:text-[15px]';

/** What in the column is no row of its own stands on the rows' line. */
export const SIDE_INSET_CLASS = 'w-full min-w-0 px-[8px]';

/** A value that a press changes. */
export const SIDE_PRESS_CLASS =
  'cursor-pointer transition-colors duration-fast ease-standard focus-outline is-hover:bg-accent aria-expanded:bg-accent disabled:cursor-default disabled:is-hover:bg-transparent';

/** The box every value's glyph stands in, so that the words line up. */
export function SideIcon({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      className="flex min-w-[16px] shrink-0 items-center justify-center text-muted-foreground max-sm:min-w-[18px]">
      {children}
    </span>
  );
}

export const sideFace: PickFace = (icon, words) => (props, anchor) => (
  <button
    {...props}
    ref={anchor}
    className={cn(SIDE_ROW_CLASS, SIDE_PRESS_CLASS)}>
    <SideIcon>{icon}</SideIcon>
    <span className="min-w-0 truncate">{words}</span>
  </button>
);

/** A group of values under a quiet name. */
export function SideSection({
  name,
  children,
}: {
  name: string;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <section aria-label={name} className="flex min-w-0 flex-col gap-[2px]">
      <h3 className="px-[8px] pb-[2px] text-[12.5px] font-medium text-muted-foreground max-sm:text-[14px]">
        {name}
      </h3>
      <div className="flex min-w-0 flex-col items-start gap-[2px]">
        {children}
      </div>
    </section>
  );
}
