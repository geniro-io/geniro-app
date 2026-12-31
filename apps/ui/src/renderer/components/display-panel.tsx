import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  BoardPanel,
  PanelGroup,
  PanelPage,
  PanelRow,
  PanelRows,
} from '../tasks/board-panel';
import { Button } from './ui/button';
import { cn } from './ui/utils';

/** The header's Display button and the panel it opens: how a list is grouped and ordered. */
export function DisplayPanelButton({
  showing,
  children,
}: {
  /** On a phone: how the list is drawn now, said by the button in place of its sliders. */
  showing?: { icon: React.ReactNode; label: string };
  children: (close: () => void) => React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const close = (): void => setOpen(false);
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
        aria-label={
          showing === undefined ? 'Display' : `Display: ${showing.label}`
        }
        className={cn(
          'text-foreground max-sm:text-[15px]',
          showing !== undefined && 'shrink-0',
          open && 'bg-accent',
        )}
        onClick={() => setOpen((current) => !current)}>
        {showing === undefined ? (
          <>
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
          </>
        ) : (
          <>
            <span aria-hidden className="flex [&_svg]:size-[17px]">
              {showing.icon}
            </span>
            <span className="font-normal">{showing.label}</span>
            <ChevronDown className="size-[12px] text-hint" aria-hidden />
          </>
        )}
      </Button>
      <BoardPanel
        open={open}
        onClose={close}
        triggerRef={triggerRef}
        label="Display">
        {children(close)}
      </BoardPanel>
    </>
  );
}

/** The pages of one panel: the way back to the first one lands on the row that led off it. */
export function usePanelPages<Page extends string>(): {
  page: Page | null;
  open: (page: Page) => void;
  back: () => void;
  /** On the box of the first page, whose rows name their page in `data-panel-row`. */
  rootRef: React.RefObject<HTMLDivElement | null>;
} {
  const [page, setPage] = useState<Page | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const cameFrom = useRef<Page | null>(null);
  useEffect(() => {
    if (page === null && cameFrom.current !== null) {
      rootRef.current
        ?.querySelector<HTMLElement>(`[data-panel-row="${cameFrom.current}"]`)
        ?.focus({ preventScroll: true });
      cameFrom.current = null;
    }
  }, [page]);
  return {
    page,
    open: (next) => {
      cameFrom.current = next;
      setPage(next);
    },
    back: () => setPage(null),
    rootRef,
  };
}

/** What a row of the list says, a press each: a pressed one is drawn. */
export function PanelProperties<T extends string>({
  names,
  hidden,
  onHidden,
}: {
  names: Readonly<Partial<Record<T, string>>>;
  hidden: readonly T[];
  onHidden: (hidden: T[]) => void;
}): React.JSX.Element {
  return (
    <PanelGroup label="Display properties">
      <div className="flex flex-wrap gap-[6px] px-[9px] pb-[8px] max-sm:px-[12px]">
        {(Object.keys(names) as T[]).map((property) => {
          const on = !hidden.includes(property);
          return (
            <button
              key={property}
              type="button"
              aria-pressed={on}
              onClick={() =>
                onHidden(
                  on
                    ? [...hidden, property]
                    : hidden.filter((name) => name !== property),
                )
              }
              className={cn(
                'h-[26px] cursor-pointer rounded-full px-[10px] text-[12.5px] ring-1 transition-colors duration-fast ring-inset focus-outline max-sm:h-touch max-sm:min-w-touch max-sm:px-[13px] max-sm:text-[15px]',
                on
                  ? 'bg-secondary text-foreground ring-transparent'
                  : 'text-hint ring-border is-hover:text-foreground',
              )}>
              {names[property]}
            </button>
          );
        })}
      </div>
    </PanelGroup>
  );
}

/** A page of a panel that offers one choice out of a few. */
export function PanelChoices<T extends string>({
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
