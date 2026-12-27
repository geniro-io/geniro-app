import {
  FOCUSABLE_SELECTOR,
  TAB_PASSES_THROUGH,
} from '../components/ui/focus-trap';

/**
 * The dialog's last tab stop. Its trap turns back at the last one, which was
 * before the page, and hears no key pressed inside the page: Tab out of the
 * page lands here and goes to the header; Shift+Tab from the header passes
 * through here to the page's own last stop.
 */
export function FramedPageEnd(): React.JSX.Element {
  return (
    <span
      data-slot="artifact-page-end"
      {...{ [TAB_PASSES_THROUGH]: '' }}
      tabIndex={0}
      aria-hidden
      className="sr-only"
      onFocus={(event) => {
        const card = event.currentTarget.closest('[role="dialog"]');
        const first = card?.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
        if (event.relatedTarget !== first && event.relatedTarget !== card) {
          first?.focus();
        }
      }}
    />
  );
}
