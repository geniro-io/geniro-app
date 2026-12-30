import { ChevronDown, SlidersHorizontal } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  BoardPanel,
  PanelPage,
  PanelRow,
  PanelRows,
} from '../tasks/board-panel';
import { Button } from './ui/button';
import { cn } from './ui/utils';

/** The header's Display button and the panel it opens: how a list is grouped and ordered. */
export function DisplayPanelButton({
  children,
}: {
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
