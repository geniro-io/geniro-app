import { Children, createContext, useContext } from 'react';
import { createPortal } from 'react-dom';

/** Where a page of Settings says what it has to say, above its rows; null where no page is around. */
export const PageBannerSlotContext = createContext<HTMLElement | null>(null);

/** The place itself, first in the page's scroll, beside the page's column class. */
export const PAGE_BANNER_SLOT_CLASS =
  'pointer-events-none sticky top-0 z-10 flex flex-col gap-[8px] bg-background pt-[8px] empty:pt-0';

/** The place at the foot of the scroll, for a page of figures none of which may move: in sight while the page scrolls, its height kept while there is nothing to say. */
export const PAGE_FOOT_BANNER_SLOT_CLASS =
  'pointer-events-none sticky bottom-0 z-10 flex min-h-[56px] flex-col justify-end gap-[8px] bg-background pb-[8px] empty:bg-transparent max-sm:min-h-[76px]';

/** What a page has to say, above its rows: it covers none of them, and stays in sight while they scroll. */
export function PageBanner({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element | null {
  const slot = useContext(PageBannerSlotContext);
  if (Children.toArray(children).length === 0) {
    return null;
  }
  if (slot === null) {
    return <>{children}</>;
  }
  return createPortal(
    <div
      data-slot="page-banner"
      className="pointer-events-auto rounded-card bg-background p-[4px] shadow-panel">
      {children}
    </div>,
    slot,
  );
}
