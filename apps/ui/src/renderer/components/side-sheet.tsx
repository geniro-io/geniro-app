import { ChevronLeft, X } from 'lucide-react';
import * as React from 'react';

import { CoveredAlertStrip } from './alert-strip';
import {
  aboveTabBarClass,
  heldTabBarStyle,
  useBottomTabBarShown,
  useHeldTabBar,
} from './bottom-tab-bar';
import {
  FLOATING_STATUS_SCROLLER,
  FloatingStatus,
  FloatingStatusCard,
} from './floating-status';
import { Button } from './ui/button';
import { pushEscapeLayer } from './ui/escape-layers';
import { focusOnNothing } from './ui/return-focus';
import { TitleLine } from './ui/title-line';
import { PHONE_TOUCH_BAR_CLASS } from './ui/touch-reach';
import { PANEL_EXIT_MS, usePresence } from './ui/use-presence';
import { cn } from './ui/utils';
import { useLatestCallback } from './use-latest-callback';
import { useNarrowViewport } from './use-narrow-viewport';
import { VISIBLE_VIEWPORT_BOX } from './use-visible-viewport';

/** What the sheet's outer element is drawn with: plain data, so a host can tell a change. */
interface SheetFrame {
  'aria-label': string | undefined;
  'data-placement': 'over' | 'beside';
  'data-visible-viewport': '' | undefined;
  'data-state': 'open' | 'closed';
  style: React.CSSProperties;
  className: string;
  hidden: boolean;
  scrim: 'open' | 'leaving' | null;
}

interface SheetHost {
  asideRef: React.RefObject<HTMLElement | null>;
  closeRef: React.RefObject<() => void>;
  show: (frame: SheetFrame) => void;
}

const SideSheetHostContext = React.createContext<SheetHost | null>(null);

function SheetAside({
  asideRef,
  frame,
  onClose,
  children,
}: {
  asideRef: React.RefObject<HTMLElement | null>;
  /** Null until the sheet inside has said what it is. */
  frame: SheetFrame | null;
  onClose: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  const { scrim = null, ...aside }: Partial<SheetFrame> = frame ?? {};
  return (
    <>
      {scrim === null ? null : (
        <div
          aria-hidden="true"
          data-slot="side-sheet-scrim"
          onClick={onClose}
          className={cn(
            'absolute inset-0 z-30 bg-overlay',
            scrim === 'leaving' && 'animate-fade-out',
          )}
        />
      )}
      <aside ref={asideRef} data-slot="side-sheet" {...aside}>
        {children}
      </aside>
    </>
  );
}

/**
 * The one outer element of a panel whose content a page swaps by `key`: the
 * sheet inside draws into it, so picking another item changes the content alone
 * and the panel does not play its entrance again. Mounted while the panel is
 * open.
 */
export function SideSheetHost({
  children,
}: {
  children: React.ReactNode;
}): React.JSX.Element {
  const [shown, setShown] = React.useState<{
    key: string;
    frame: SheetFrame;
  } | null>(null);
  const asideRef = React.useRef<HTMLElement | null>(null);
  const closeRef = React.useRef<() => void>(() => undefined);
  const host = React.useMemo<SheetHost>(
    () => ({
      asideRef,
      closeRef,
      show: (frame) => {
        const key = JSON.stringify(frame);
        setShown((current) =>
          current?.key === key ? current : { key, frame },
        );
      },
    }),
    [],
  );
  return (
    <SheetAside
      asideRef={asideRef}
      frame={shown?.frame ?? null}
      onClose={() => closeRef.current()}>
      <SideSheetHostContext.Provider value={host}>
        {children}
      </SideSheetHostContext.Provider>
    </SheetAside>
  );
}

/**
 * The sheet at a page's right edge: the side columns' ground with a hairline
 * at its left, a head, optional tabs under it, its content, and an optional
 * footer docked at the bottom.
 *
 * The head is the title (14/600) and ×, or — given `lead` — a member's or a
 * task's head: the lead (an avatar), the title over a `sub` line, the
 * `actions` and ×. `banner` is a problem pinned under the head.
 *
 * `placement="over"` slides over the page, which never moves under it;
 * `scrim` dims the page (a tablet) and closes on a press there.
 * `placement="beside"` stands in the page's row: the page narrows and its
 * columns keep their width. `resizeHandle` sits on its left edge. Below `sm`
 * a `phoneBar` makes it a full-screen page with a "‹ title" bar carrying the
 * actions. Escape closes it. `actions` is mounted once, in the row the
 * width shows (phone bar, top bar or head), so a ref or a menu inside it has
 * one owner.
 *
 * Over is placed against its nearest positioned ancestor, so the screen that
 * owns it decides the area it covers. Inside a `SideSheetHost` the host draws
 * the outer element.
 */
export function SideSheet({
  open,
  onClose,
  title,
  label,
  lead,
  sub,
  actions,
  banner,
  tabs,
  footer,
  status,
  topBar,
  width = 360,
  placement = 'over',
  scrim = false,
  resizeHandle,
  phoneBar,
  phonePage = false,
  back,
  backStatus,
  wrapHead = false,
  className,
  bodyClassName,
  children,
}: {
  open: boolean;
  onClose: () => void;
  /** Null where the content brings a title of its own: no head is drawn, `phoneBar` closes the page. */
  title: React.ReactNode;
  /** The accessible name when the title is a node rather than text. */
  label?: string;
  /** A member's avatar or a task's mark before the title. */
  lead?: React.ReactNode;
  /** One line under the title (`cursor · gpt-5 · QA`). */
  sub?: React.ReactNode;
  /** Controls before × (a ⋯ menu, the main action). */
  actions?: React.ReactNode;
  /** A problem pinned under the head. */
  banner?: React.ReactNode;
  /** A `TabStrip` under the head. */
  tabs?: React.ReactNode;
  /** Docked under the scrolling content (a follow-up field, Restore). */
  footer?: React.ReactNode;
  /** A status that comes and goes, floated over the content's end so that nothing moves; an empty one draws nothing. */
  status?: React.ReactNode;
  /**
   * A row above the title (a task's mark and status): it carries the actions
   * and ×, and the title with its `sub` goes on a line of its own under it.
   */
  topBar?: React.ReactNode;
  /** 360 or 420; a resizable sheet passes the width it is dragged to. */
  width?: number;
  placement?: 'over' | 'beside';
  scrim?: boolean;
  resizeHandle?: React.ReactNode;
  /** The phone page's back bar: what Back returns to, and a line under it. */
  phoneBar?: { title: React.ReactNode; sub?: React.ReactNode };
  /** A full-screen page on a phone whose own head carries the ‹, in place of `phoneBar`. */
  phonePage?: boolean;
  /**
   * The sheet shows a page of its own inside: a ‹ before the title goes back
   * to the page before it, and so does Escape; the actions and × step aside.
   */
  back?: { label: string; onBack: () => void };
  /** At the right of the ‹ row, where the actions stand on the page before it. */
  backStatus?: React.ReactNode;
  /** The title and the text under it read whole; only a text past 40% of the window scrolls in its place. */
  wrapHead?: boolean;
  className?: string;
  bodyClassName?: string;
  children: React.ReactNode;
}): React.JSX.Element | null {
  const { mounted, leaving } = usePresence(open, PANEL_EXIT_MS);
  // Stable, so a re-render with a new `onClose` never moves this sheet back
  // above an overlay opened from inside it.
  const close = useLatestCallback(
    () => (back === undefined ? onClose() : back.onBack()),
    [],
  );

  // A layout effect runs before every passive one in its commit, so an overlay
  // that opens inside this sheet as the sheet itself opens still ranks above it.
  React.useLayoutEffect(() => {
    if (!open) {
      return;
    }
    return pushEscapeLayer({ close });
  }, [open, close]);

  const host = React.useContext(SideSheetHostContext);
  const ownAsideRef = React.useRef<HTMLElement | null>(null);
  const asideRef = host?.asideRef ?? ownAsideRef;
  React.useEffect(() => {
    if (!open) {
      return;
    }
    let opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const remember = (event: FocusEvent): void => {
      if (
        event.target instanceof HTMLElement &&
        !(asideRef.current?.contains(event.target) ?? false)
      ) {
        opener = event.target;
      }
    };
    document.addEventListener('focusin', remember);
    return () => {
      document.removeEventListener('focusin', remember);
      const active = document.activeElement;
      const lost =
        focusOnNothing(active) || (asideRef.current?.contains(active) ?? false);
      if (lost && opener?.isConnected === true) {
        opener.focus({ preventScroll: true });
      }
    };
  }, [open, asideRef]);

  const narrow = useNarrowViewport();
  const page = phoneBar !== undefined || phonePage;
  const asPage = page && narrow;
  const asPageRef = React.useRef(asPage);
  asPageRef.current = asPage;
  const backButton = React.useRef<HTMLButtonElement>(null);
  // Opened as a page it covers the screen, so the keyboard starts on its Back;
  // declared after the effect above, which has noted what to give focus back to.
  React.useEffect(() => {
    if (
      open &&
      asPageRef.current &&
      asideRef.current?.contains(document.activeElement) === false
    ) {
      backButton.current?.focus({ preventScroll: true });
    }
  }, [open, asideRef]);
  const tabBarShown = useBottomTabBarShown();
  const heldTabBar = useHeldTabBar();

  const frame: SheetFrame = {
    'aria-label': typeof title === 'string' ? title : label,
    'data-placement': placement,
    'data-visible-viewport': page && !tabBarShown ? '' : undefined,
    'data-state': leaving ? 'closed' : 'open',
    style: { width, ...(page ? heldTabBarStyle(heldTabBar) : undefined) },
    className: cn(
      'flex max-w-full flex-col border-l border-border bg-sidebar text-foreground',
      placement === 'over'
        ? 'absolute inset-y-0 right-0 z-40'
        : 'relative h-full min-h-0 shrink-0',
      leaving ? 'animate-sheet-out-right' : 'animate-sheet-in-right',
      page &&
        'max-sm:fixed max-sm:inset-x-0 max-sm:top-0 max-sm:z-40 max-sm:!w-full max-sm:border-l-0 max-sm:bg-background max-sm:pt-[env(safe-area-inset-top)] max-sm:pr-[env(safe-area-inset-right)] max-sm:pl-[env(safe-area-inset-left)]',
      page && (tabBarShown ? aboveTabBarClass(heldTabBar) : 'max-sm:bottom-0'),
      page &&
        !tabBarShown && [
          VISIBLE_VIEWPORT_BOX,
          // Safari draws the page under its floating bars, below what it calls visible.
          'max-sm:after:absolute max-sm:after:inset-x-0 max-sm:after:top-full max-sm:after:h-screen max-sm:after:bg-background',
        ],
      className,
    ),
    hidden: !mounted,
    scrim: scrim && mounted ? (leaving ? 'leaving' : 'open') : null,
  };
  React.useLayoutEffect(() => {
    if (host !== null) {
      host.closeRef.current = onClose;
      host.show(frame);
    }
  });

  if (!mounted) {
    return null;
  }

  const rich = lead !== undefined || sub !== undefined || phonePage;

  const content = (
    <SideSheetHostContext.Provider value={null}>
      {resizeHandle}
      {phoneBar !== undefined ? (
        <div
          data-slot="side-sheet-phone-bar"
          className={cn(
            'hidden shrink-0 gap-[6px] pr-[8px] pl-[4px] max-sm:flex',
            phoneBar.sub === undefined
              ? 'h-[52px] items-center'
              : 'items-start pt-[14px] pb-[4px]',
          )}>
          <TitleLine>
            <Button
              ref={backButton}
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Back"
              className="size-touch"
              onClick={onClose}>
              <ChevronLeft className="size-[20px]" />
            </Button>
          </TitleLine>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[15px] leading-[22px] font-semibold">
              {phoneBar.title}
            </span>
            {phoneBar.sub === undefined ? null : (
              <span
                data-slot="side-sheet-phone-sub"
                className="flex min-w-0 items-center gap-[6px] text-[12px] text-muted-foreground">
                {typeof phoneBar.sub === 'string' ? (
                  <span className="min-w-0 truncate">{phoneBar.sub}</span>
                ) : (
                  phoneBar.sub
                )}
              </span>
            )}
          </div>
          {asPage ? (
            <TitleLine className={PHONE_TOUCH_BAR_CLASS}>{actions}</TitleLine>
          ) : null}
        </div>
      ) : null}
      {asPage ? <CoveredAlertStrip /> : null}
      {topBar === undefined ? null : (
        <div
          data-slot="side-sheet-top-bar"
          className={cn(
            'flex shrink-0 items-center gap-[8px] pt-[12px] pr-[12px] pl-[16px]',
            page && 'max-sm:hidden',
          )}>
          <div className="flex min-w-0 flex-1 items-center gap-[8px]">
            {topBar}
          </div>
          <div
            className={cn(
              'flex shrink-0 items-center gap-[4px]',
              PHONE_TOUCH_BAR_CLASS,
            )}>
            {asPage ? null : actions}
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Close"
              onClick={onClose}>
              <X className="size-[16px]" />
            </Button>
          </div>
        </div>
      )}
      <div
        hidden={title === null}
        data-slot="side-sheet-head"
        className={cn(
          'flex shrink-0 items-center gap-[12px] pt-[14px] pr-[12px] pb-[10px] pl-[16px] [&[hidden]]:hidden',
          !rich && 'gap-[8px]',
          back !== undefined && 'gap-[8px] pl-[10px]',
          wrapHead && sub !== undefined && 'items-start',
          phonePage && 'max-sm:px-[16px] max-sm:pt-[14px] max-sm:pb-[14px]',
        )}>
        {back !== undefined || phonePage ? (
          <Button
            ref={phoneBar === undefined ? backButton : undefined}
            type="button"
            variant="ghost"
            size="icon"
            data-slot="side-sheet-back"
            aria-label={back?.label ?? 'Back'}
            className={cn(
              'shrink-0 max-sm:-ml-[12px] max-sm:size-touch',
              back === undefined && 'sm:hidden',
            )}
            onClick={close}>
            <ChevronLeft className="size-[16px] max-sm:size-[20px]" />
          </Button>
        ) : null}
        {lead}
        <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
          <div
            data-slot="side-sheet-title"
            className={cn(
              'min-w-0',
              wrapHead ? 'break-words' : 'truncate',
              rich
                ? phonePage
                  ? 'text-[15px] leading-[21px] font-semibold max-sm:text-[17px] max-sm:leading-[24px]'
                  : 'text-[16px] font-semibold'
                : 'type-page-header',
            )}>
            {title}
          </div>
          {sub === undefined ? null : (
            <div
              className={cn(
                'min-w-0 text-[12.5px] text-muted-foreground max-sm:text-[13px]',
                wrapHead
                  ? 'max-h-[40vh] overflow-y-auto leading-[18px] break-words'
                  : 'truncate',
              )}>
              {sub}
            </div>
          )}
        </div>
        <div
          className={cn(
            'flex shrink-0 items-center gap-[4px]',
            PHONE_TOUCH_BAR_CLASS,
            phoneBar !== undefined && 'max-sm:hidden',
            (topBar !== undefined || back !== undefined) && 'hidden',
          )}>
          {topBar === undefined && back === undefined && (phonePage || !asPage)
            ? actions
            : null}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close"
            className={cn(phonePage && 'max-sm:hidden')}
            onClick={onClose}>
            <X className="size-[16px]" />
          </Button>
        </div>
        {back === undefined || backStatus === undefined ? null : (
          <div className="flex shrink-0 items-center pr-[4px]">
            {backStatus}
          </div>
        )}
      </div>
      {banner === undefined ? null : (
        <div className="shrink-0 px-[16px] pb-[10px]">{banner}</div>
      )}
      {tabs === undefined ? null : (
        <div className="shrink-0 px-[16px]">{tabs}</div>
      )}
      <div
        data-slot="side-sheet-body"
        className={cn(
          'flex min-h-0 flex-1 flex-col gap-[14px] overflow-y-auto px-[16px] pt-[12px] pb-[14px]',
          bodyClassName,
          status !== undefined && [
            FLOATING_STATUS_SCROLLER,
            'pb-[max(80px,var(--floating-status-room,0px))]',
          ],
        )}>
        {children}
      </div>
      {status === undefined ? null : (
        <FloatingStatus>
          <FloatingStatusCard>{status}</FloatingStatusCard>
        </FloatingStatus>
      )}
      {footer === undefined ? null : (
        <div
          data-slot="side-sheet-footer"
          className="shrink-0 border-t border-border px-[12px] py-[10px]">
          {footer}
        </div>
      )}
    </SideSheetHostContext.Provider>
  );
  return host !== null ? (
    content
  ) : (
    <SheetAside asideRef={ownAsideRef} frame={frame} onClose={onClose}>
      {content}
    </SheetAside>
  );
}
