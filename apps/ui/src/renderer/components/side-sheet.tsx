import { X } from 'lucide-react';
import * as React from 'react';

import { Button } from './ui/button';
import { pushEscapeLayer } from './ui/escape-layers';
import { PANEL_EXIT_MS, usePresence } from './ui/use-presence';
import { cn } from './ui/utils';
import { useLatestCallback } from './use-latest-callback';

/**
 * The sheet that slides over a page from its right edge: the side columns'
 * ground with a hairline at its left, a header (14/600 title and ×), optional
 * tabs under it, then its content. 360 or 420 wide. It slides in the panel
 * step over the page, which never moves under it; `scrim` dims the page (a
 * tablet) and closes on a press there. Escape closes it.
 *
 * It is placed against its nearest positioned ancestor, so the screen that
 * owns it decides the area it covers.
 */
export function SideSheet({
  open,
  onClose,
  title,
  tabs,
  width = 360,
  scrim = false,
  hideTitle = false,
  className,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  /** A `TabStrip` under the header. */
  tabs?: React.ReactNode;
  width?: 360 | 420;
  scrim?: boolean;
  /**
   * Draws no title in the header row; the title stays the sheet's accessible
   * name. For a sheet whose own tabs already say what it is.
   */
  hideTitle?: boolean;
  className?: string;
  children: React.ReactNode;
}): React.JSX.Element | null {
  const { mounted, leaving } = usePresence(open, PANEL_EXIT_MS);
  // Stable, so a re-render with a new `onClose` never moves this sheet back
  // above an overlay opened from inside it.
  const close = useLatestCallback(() => onClose(), []);

  React.useEffect(() => {
    if (!open) {
      return;
    }
    return pushEscapeLayer({ close });
  }, [open, close]);

  if (!mounted) {
    return null;
  }

  return (
    <>
      {scrim ? (
        <div
          aria-hidden="true"
          data-slot="side-sheet-scrim"
          onClick={onClose}
          className={cn(
            'absolute inset-0 z-30 bg-overlay',
            leaving ? 'animate-fade-out' : 'animate-fade-in',
          )}
        />
      ) : null}
      <aside
        aria-label={typeof title === 'string' ? title : undefined}
        data-slot="side-sheet"
        data-state={leaving ? 'closed' : 'open'}
        className={cn(
          'absolute inset-y-0 right-0 z-40 flex max-w-full flex-col border-l border-border bg-sidebar text-foreground',
          width === 420 ? 'w-[420px]' : 'w-[360px]',
          leaving ? 'animate-sheet-out-right' : 'animate-sheet-in-right',
          className,
        )}>
        <div className="flex shrink-0 items-center gap-[8px] pt-[14px] pr-[12px] pb-[10px] pl-[16px]">
          {hideTitle ? (
            <>
              <span className="sr-only">{title}</span>
              <span className="flex-1" />
            </>
          ) : (
            <div
              data-slot="side-sheet-title"
              className="min-w-0 flex-1 truncate type-page-header">
              {title}
            </div>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close"
            onClick={onClose}>
            <X className="size-[16px]" />
          </Button>
        </div>
        {tabs === undefined ? null : (
          <div className="shrink-0 px-[16px]">{tabs}</div>
        )}
        <div className="flex min-h-0 flex-1 flex-col gap-[14px] overflow-y-auto px-[16px] pt-[12px] pb-[14px]">
          {children}
        </div>
      </aside>
    </>
  );
}
