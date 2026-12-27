import { Children, createContext, useContext } from 'react';
import { createPortal } from 'react-dom';

/** Where a page of Settings lays what it has to say over its top edge; null where no page is around. */
export const PageBannerSlotContext = createContext<HTMLElement | null>(null);

/** A failure said over the top of the page, so nothing on it moves. */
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
