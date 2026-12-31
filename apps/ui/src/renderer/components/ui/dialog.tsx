import { ChevronLeft, X } from 'lucide-react';
import * as React from 'react';
import { createPortal } from 'react-dom';

import { CoveredAlertStrip } from '../alert-strip';
import {
  aboveTabBarClass,
  heldTabBarStyle,
  TabBarScrim,
  useBottomTabBarShown,
  useHeldTabBar,
} from '../bottom-tab-bar';
import { useReportOverlayOpen } from '../browser-occlusion';
import { focusRaisesKeyboard } from '../hardware-keyboard';
import { LeaveQuestion, type Loss, lossOf } from '../leave-question';
import { MiddleCutText } from '../middle-cut-text';
import {
  registerBackQuestion,
  registerOverlayCloser,
  type TypedWords,
  typedWordsIn,
  withdrawBackQuestions,
  wordsHolderOf,
} from '../overlay-closers';
import { useLatestCallback } from '../use-latest-callback';
import { useNarrowViewport } from '../use-narrow-viewport';
import { usePageBox } from '../use-page-box';
import {
  FULL_SCREEN_BACK_OWNER,
  phoneBackSettling,
  usePhoneBackEntry,
  usePhoneBackHold,
} from '../use-phone-back-entry';
import { VISIBLE_VIEWPORT_BOX } from '../use-visible-viewport';
import { Button } from './button';
import { pushEscapeLayer } from './escape-layers';
import { FOCUSABLE_SELECTOR, trapTab } from './focus-trap';
import { swallowHeldKey } from './held-key';
import { MenuAnchorContext } from './menu-anchor';
import {
  focusHomeIfLost,
  focusOnNothing,
  returnTargetOf,
} from './return-focus';
import { Spinner } from './spinner';
import { showInTopLayer } from './top-layer';
import { PHONE_TOUCH_BAR_CLASS } from './touch-reach';
import { useBackdropPress } from './use-backdrop-press';
import { useSheetDrag } from './use-sheet-drag';
import { cn } from './utils';

/** A viewer header's icon button: the corner ✕'s box and glyph, for every icon control beside it. */
export const VIEWER_HEADER_BUTTON_CLASS = 'size-[44px] [&>svg]:size-[20px]';
/** The glyph inside it, set on the glyph itself: a classless one takes the button's own icon size. */
export const VIEWER_HEADER_GLYPH_CLASS = 'size-[20px]';

const KEEP_OPEN = (): void => undefined;

/**
 * A page's title: its name and one quiet line about it, beside each other in a
 * window and one over the other on a phone, then the page's own controls.
 */
export function DialogPageTitle({
  title,
  detail = null,
  cutMiddle = false,
  children,
}: {
  title: string;
  detail?: React.ReactNode;
  /** A file's name: both its ends tell it from its neighbours, so short of room it loses its middle. */
  cutMiddle?: boolean;
  children?: React.ReactNode;
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 items-center gap-[8px]">
      <div className="flex min-w-0 flex-1 items-center gap-[10px] max-sm:flex-col max-sm:items-stretch max-sm:gap-0">
        <span
          title={title}
          className="max-w-full min-w-0 truncate text-[14px] font-semibold max-sm:text-[17px] max-sm:leading-[22px] sm:shrink-0 sm:max-w-[60%]">
          {cutMiddle ? <MiddleCutText text={title} /> : title}
        </span>
        {detail === null ? null : (
          <div
            data-slot="dialog-page-detail"
            className="flex min-w-0 flex-1 items-center gap-[6px] text-[12.5px] font-normal whitespace-nowrap text-muted-foreground max-sm:text-[13px] max-sm:leading-[18px]">
            {typeof detail === 'string' ? (
              <span className="min-w-0 truncate" title={detail}>
                {detail}
              </span>
            ) : (
              detail
            )}
          </div>
        )}
      </div>
      {children === undefined ? null : (
        <div
          className={cn(
            'flex shrink-0 items-center gap-[4px]',
            PHONE_TOUCH_BAR_CLASS,
          )}>
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * True inside a surface the platform's Back closes (a viewer, a bottom sheet, a
 * phone page): a dialog opened there takes Back first.
 */
export const DialogTakesBackContext = React.createContext(false);

/**
 * The close of the viewer a surface sits in, the one its Back closes; null
 * outside a viewer. A frame whose own history the platform's Back stepped
 * closes it through this.
 */
export const ViewerCloseContext = React.createContext<(() => void) | null>(
  null,
);

/** Text the user typed into a field of the dialog's own, not a search box or a menu's filter. */
function isTypedInput(target: EventTarget): boolean {
  if (
    !(target instanceof HTMLElement) ||
    target.closest(
      '[data-slot="search-field"], [data-slot="menu-panel"], [role="searchbox"]',
    ) !== null
  ) {
    return false;
  }
  return (
    target instanceof HTMLTextAreaElement ||
    target.isContentEditable ||
    (target instanceof HTMLInputElement &&
      ['text', 'email', 'url', 'number', 'tel', 'password', ''].includes(
        target.type,
      ))
  );
}

/**
 * How long after a tap closes a full-screen view a tap on the same spot is
 * swallowed: the second tap of a double tap would otherwise land on what the
 * view covered (the thread header's ⋯ under its ×) once a Navigation API
 * closes it between the two taps. A tap anywhere else (a tab) goes through.
 * `ConfirmDialog` uses it where its button comes to mean another action.
 */
export const DOUBLE_TAP_MS = 400;

/** How far from the × a tap still counts as the second tap of a double tap. */
export const DOUBLE_TAP_SLOP_PX = 24;

export function swallowFollowingTap(near: DOMRect): () => void {
  const types = ['pointerdown', 'pointerup', 'click'] as const;
  const swallow = (event: Event): void => {
    const { clientX, clientY } = event as MouseEvent;
    if (
      clientX < near.left - DOUBLE_TAP_SLOP_PX ||
      clientX > near.right + DOUBLE_TAP_SLOP_PX ||
      clientY < near.top - DOUBLE_TAP_SLOP_PX ||
      clientY > near.bottom + DOUBLE_TAP_SLOP_PX
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  };
  for (const type of types) {
    window.addEventListener(type, swallow, true);
  }
  const stop = (): void => {
    clearTimeout(timer);
    for (const type of types) {
      window.removeEventListener(type, swallow, true);
    }
  };
  const timer = setTimeout(stop, DOUBLE_TAP_MS);
  return stop;
}

/** The leave question over a window: a Back while it is up is Keep editing. */
export function DialogLeaveQuestion({
  loss,
  onKeep,
  onLeave,
}: React.ComponentProps<typeof LeaveQuestion>): React.JSX.Element {
  const keep = useLatestCallback(onKeep, []);
  React.useEffect(() => registerBackQuestion(keep), [keep]);
  return (
    // A Back raises it with no press behind it, so it takes no entry of its own.
    <DialogTakesBackContext.Provider value={false}>
      <LeaveQuestion loss={loss} onKeep={onKeep} onLeave={onLeave} />
    </DialogTakesBackContext.Provider>
  );
}

/**
 * A minimal modal dialog: a dark backdrop + a centered token-styled card.
 * Closes on Escape, backdrop click, or the corner ✕, unless `dismissible` is
 * false. Owns the modal focus contract (no dep): on open, focus moves to `initialFocus` when given, else to
 * the first focusable child after the ✕ (the card itself as fallback), Tab
 * cycles inside the card, and close
 * restores focus to the opener — aria-modal promises assistive tech the
 * background does not exist, so keyboard focus must not walk it either.
 *
 * Escape closes only the dialog on TOP (see `pushEscapeLayer`), and never one whose
 * control inside it already handled the key (`preventDefault`).
 *
 * Portalled to `document.body`: an ancestor's `overflow`, `transform` or CSS
 * `zoom` would otherwise clip, move or scale the fixed overlay (a chat in a
 * floating window, a zoomed command-center card), and a dialog opened from
 * inline content (a markdown image inside a `<p>`) leaves no block markup there.
 * Shown in the top layer, so a viewport popover it was opened from (the answer
 * popover's question card) cannot paint over it.
 *
 * A dismissible viewer — a full-screen dialog or one marked `viewer` — and any
 * dismissible dialog opened inside one, a bottom sheet or a page that provides
 * `DialogTakesBackContext` holds a browser history entry while open, so the
 * platform's Back closes the top one; the ✕, Escape and the
 * backdrop pop that entry rather than close beside it, so every way out runs
 * `onClose` exactly once; a `draft` whose `onClose` may ask keeps the entry.
 * Where a platform Back would lose typed words it asks first, unless `draft` or
 * `asksOnClose` leaves that to `onClose`; with `holdsText` the ✕, Escape and
 * the backdrop ask too. A viewer's ✕ is 44px and sits inside the safe area.
 *
 * In the desktop window it also keeps clear of the macOS window buttons
 * (`window-controls.ts`): a card stays below the title bar's band, and a
 * full-screen dialog's header starts where the title bar's content does.
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  className,
  fullScreen = false,
  page = false,
  viewer = false,
  flush = false,
  bare = false,
  coversTabBar = false,
  initialFocus,
  coversBrowser = true,
  dismissible = true,
  closeHeld = false,
  phoneSheet = false,
  draft,
  asksOnClose = false,
  holdsText,
  label,
}: {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  /** The dialog's name for assistive tech, in place of a title that holds more than its name. */
  label?: string;
  children: React.ReactNode;
  className?: string;
  /** Fill the window, with no card border, rounded corners or content padding. */
  fullScreen?: boolean;
  /**
   * A full-screen dialog that reads as a page of the app: its way out is a
   * back chevron at the left. On a phone the tab bar under it stays lit; on the
   * Mac it covers the app's content, with the title bar and the rail in reach.
   */
  page?: boolean;
  /**
   * A window the user looks at rather than fills in (a picture, a report): it
   * takes a full-screen dialog's Back entry and 44px close in the safe area,
   * while keeping its card. A full-screen dialog is always one.
   */
  viewer?: boolean;
  /**
   * No content padding, in a card: the content draws its own edges and
   * scrolls its own parts (a hosted chat screen's transcript over its composer).
   */
  flush?: boolean;
  /**
   * No card, header or ✕ of the dialog's own, for a full-screen view that draws
   * its surfaces over the dimmed page and closes through `ViewerCloseContext`.
   */
  bare?: boolean;
  /** A phone page of its own: it stands over the tab bar instead of ending above it, so its own control must close it. */
  coversTabBar?: boolean;
  /**
   * What takes focus as the dialog opens, in place of its first focusable
   * child — for a view whose first control is not where a reader starts (a
   * `?` that would open its explanation over everything else).
   */
  initialFocus?: React.RefObject<HTMLElement | null>;
  /** False only for a dialog that hosts the in-app browser's own view. */
  coversBrowser?: boolean;
  /**
   * False: no corner ✕, and Escape and a backdrop click do nothing. Only the
   * dialog's own controls close it.
   */
  dismissible?: boolean;
  /**
   * A request of the dialog's own is on its way, so closing it now would lose
   * the answer. The ✕ is held like a busy button (dimmed, `aria-disabled`,
   * still focusable and the same size), and Escape, a backdrop press and a
   * press on the phone's tab bar close nothing until it is false again. On a
   * page with its own history entry (an open thread, a Settings section, a
   * sheet, a viewer) the platform's Back closes nothing either
   * (`usePhoneBackHold`).
   */
  closeHeld?: boolean;
  /**
   * On a phone the card is a sheet from the bottom edge, as wide as the window,
   * with a grip in place of the ✕: a swipe down and the platform's Back close
   * it like `BottomSheet`. For a question whose own buttons answer it.
   */
  phoneSheet?: boolean;
  /**
   * Edits the dialog keeps until its own Save, which `onClose` asks about
   * before it drops them. The phone's tab bar asks for itself while they are
   * `unsaved`, then closes through `drop`. While `onClose` `mayAsk`, no way
   * out takes the dialog's Back entry ahead of it, so the dialog still holds
   * it under the question (`asking`) and a Back there is `stay`.
   */
  draft?: {
    unsaved: () => boolean;
    mayAsk: () => boolean;
    asking: boolean;
    stay: () => void;
    drop: () => void;
  };
  /** `onClose` itself asks before it drops typed words, so a platform Back adds no question. */
  asksOnClose?: boolean;
  /**
   * Whether the window holds typed text that closing would lose. Given, the ✕,
   * Escape and a press outside ask before they drop it, and a Back and the tab
   * bar go by it rather than by what was ever typed there. The window's own
   * Cancel does not ask.
   */
  holdsText?: () => boolean;
}): React.JSX.Element | null {
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const titleId = React.useId();
  const takesBack = React.useContext(DialogTakesBackContext);
  const isViewer = fullScreen || viewer;
  const narrow = useNarrowViewport();
  const phonePage = narrow && page;
  const windowPage = !narrow && page && fullScreen;
  const pageBox = usePageBox(open && windowPage);
  const sheet = narrow && phoneSheet;
  const scrimRef = React.useRef<HTMLDivElement | null>(null);
  const [leaving, setLeaving] = React.useState(false);
  const holdsEntry = open && dismissible && (isViewer || takesBack || sheet);
  usePhoneBackHold(open && closeHeld);
  const closeIfFree = closeHeld ? KEEP_OPEN : onClose;
  const onCloseRef = React.useRef(closeIfFree);
  onCloseRef.current = closeIfFree;
  const draftRef = React.useRef(draft);
  draftRef.current = draft;
  const typedRef = React.useRef(new Set<Element>());
  const [leaveAsked, setLeaveAsked] = React.useState<Loss | null>(null);
  const typedNow = useLatestCallback((): TypedWords => {
    if (holdsText === undefined) {
      return typedWordsIn(typedRef.current);
    }
    return holdsText() ? 'lost' : null;
  }, []);
  // A Back while a question of the window's is up is Keep editing.
  const keepsOnBack = useLatestCallback((): boolean | (() => void) => {
    if (withdrawBackQuestions()) {
      return true;
    }
    if (asksOnClose || closeHeld) {
      return false;
    }
    const held = draftRef.current;
    if (held !== undefined) {
      if (held.asking) {
        held.stay();
        return true;
      }
      return held.mayAsk() && (() => onCloseRef.current());
    }
    const loss = lossOf(typedNow());
    setLeaveAsked(loss);
    return loss !== null;
  }, []);
  const close = usePhoneBackEntry(
    FULL_SCREEN_BACK_OWNER,
    holdsEntry,
    closeIfFree,
    {
      overFrame: true,
      // A draft may close by itself on the entry it kept, which a later Back then steps over.
      passWhenClosed: !isViewer || draft !== undefined,
      onLeaving: () => setLeaving(true),
      keeps: keepsOnBack,
    },
  );
  const dismiss = useLatestCallback((): void => {
    if (draftRef.current?.mayAsk() === true) {
      onCloseRef.current();
    } else if (holdsText?.() === true) {
      setLeaveAsked('lost');
    } else {
      close();
    }
  }, []);
  React.useEffect(() => {
    if (!open) {
      setLeaving(false);
      setLeaveAsked(null);
    }
  }, [open]);
  const tabBarShown = useBottomTabBarShown();
  const heldTabBar = useHeldTabBar();
  const limitedByTabBar = dismissible && tabBarShown && !coversTabBar;
  // The Escape layer must not re-register on a render: that would move an OUTER
  // dialog back to the top of the stack, over the dialog the user opened last.
  // `dismiss` is stable and reads the latest `onClose` itself; the rest goes
  // through refs.
  const dismissibleRef = React.useRef(dismissible && !closeHeld);
  dismissibleRef.current = dismissible && !closeHeld;
  const initialFocusRef = React.useRef(initialFocus);
  initialFocusRef.current = initialFocus;

  useReportOverlayOpen(open && coversBrowser);

  React.useEffect(() => {
    if (!open) {
      return;
    }
    return pushEscapeLayer({
      close: () => {
        if (dismissibleRef.current) {
          dismiss();
        }
      },
      surface: () => cardRef.current,
    });
  }, [open, dismiss]);

  React.useEffect(() => {
    if (!open || !dismissible) {
      return;
    }
    typedRef.current.clear();
    return registerOverlayCloser(
      () => {
        if (!phoneBackSettling()) {
          (draftRef.current?.drop ?? onCloseRef.current)();
        }
      },
      () => {
        const held = draftRef.current;
        if (held === undefined) {
          return typedNow();
        }
        return held.unsaved() ? 'lost' : null;
      },
    );
  }, [open, dismissible, typedNow]);

  React.useEffect(() => {
    if (!open) {
      return;
    }
    const opener =
      document.activeElement instanceof HTMLElement &&
      !focusOnNothing(document.activeElement)
        ? document.activeElement
        : null;
    const openerGone = returnTargetOf(opener);
    const card = cardRef.current;
    const focusables = [
      ...(card?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []),
    ];
    // Prefer the first focusable AFTER the corner ✕ (a form's input/button);
    // the card itself is the fallback for a content-only popup.
    const initial =
      initialFocusRef.current?.current ??
      focusables.find((el) => !el.matches('[data-slot="dialog-close"]')) ??
      focusables[0];
    // On a touch screen a field focused by script raises the keyboard and puts
    // the tab bar aside, so the card takes focus until the user picks a field.
    (focusRaisesKeyboard(initial ?? null) ? card : (initial ?? card))?.focus();
    const stopHeldKey = swallowHeldKey();
    return () => {
      stopHeldKey();
      // Restore the opener on close — otherwise focus falls to <body> and a
      // keyboard user restarts from the top of the window. An opener that went
      // with its sheet hands over to where that sheet gives focus back; a
      // dialog that opened by itself, or whose opener left nothing behind,
      // gives it to the app's content.
      if (opener?.isConnected) {
        opener.focus();
      } else if (openerGone?.isConnected) {
        openerGone.focus();
      } else {
        focusHomeIfLost();
      }
    };
  }, [open]);

  const backdropPress = useBackdropPress(
    cardRef,
    dismissible && !closeHeld ? dismiss : undefined,
  );

  useSheetDrag({
    panel: cardRef,
    scrim: scrimRef,
    enabled: open && sheet && dismissible && !closeHeld,
    onDismiss: dismiss,
  });

  const trapCardTab = (event: React.KeyboardEvent): void => {
    if (cardRef.current) {
      trapTab(cardRef.current, event);
    }
  };

  if (!open) {
    return null;
  }

  const closeButton = dismissible ? (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      data-slot="dialog-close"
      className={cn(
        'shrink-0 text-muted-foreground',
        windowPage
          ? 'size-[30px]'
          : isViewer
            ? VIEWER_HEADER_BUTTON_CLASS
            : 'size-[28px] max-sm:size-touch',
      )}
      aria-label={phonePage || windowPage ? 'Back' : 'Close'}
      aria-disabled={closeHeld || undefined}
      onClick={
        closeHeld
          ? undefined
          : (event) => {
              if (
                isViewer &&
                (event.nativeEvent as Partial<PointerEvent>).pointerType ===
                  'touch'
              ) {
                swallowFollowingTap(
                  event.currentTarget.getBoundingClientRect(),
                );
              }
              dismiss();
            }
      }>
      {phonePage || windowPage ? (
        <ChevronLeft
          className={windowPage ? 'size-[18px]' : VIEWER_HEADER_GLYPH_CLASS}
        />
      ) : (
        <X className={isViewer ? VIEWER_HEADER_GLYPH_CLASS : 'size-[16px]'} />
      )}
    </Button>
  ) : null;

  const dialog = createPortal(
    <div
      ref={(node) => {
        if (node !== null) {
          showInTopLayer(node);
        }
      }}
      popover="manual"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      aria-labelledby={
        label === undefined && title !== undefined ? titleId : undefined
      }
      data-covers-browser={coversBrowser ? '' : undefined}
      data-visible-viewport={tabBarShown ? undefined : ''}
      data-leaving={leaving ? '' : undefined}
      data-page={windowPage ? '' : undefined}
      style={pageBox ?? (dismissible ? heldTabBarStyle(heldTabBar) : undefined)}
      className={cn(
        // Electron's title-bar drag region still intercepts native presses
        // beneath an overlay, regardless of its z-index. Exclude the whole
        // modal so its header controls and backdrop receive clicks there too.
        'app-no-drag fixed inset-0 z-50 m-0 flex w-full items-center justify-center overflow-visible border-0 bg-transparent text-foreground',
        fullScreen && 'h-dvh p-0',
        viewer &&
          !fullScreen &&
          'h-dvh pt-[max(1rem,env(safe-area-inset-top),var(--window-controls-top,0px))] pr-[max(1rem,env(safe-area-inset-right))] pb-[max(1rem,env(safe-area-inset-bottom),var(--window-controls-top,0px))] pl-[max(1rem,env(safe-area-inset-left))]',
        !isViewer &&
          'h-full px-[16px] py-[max(16px,var(--window-controls-top,0px))]',
        sheet && 'items-end p-0',
        limitedByTabBar && ['max-sm:h-auto', aboveTabBarClass(heldTabBar)],
        !tabBarShown && VISIBLE_VIEWPORT_BOX,
        viewer &&
          !fullScreen &&
          limitedByTabBar &&
          'max-sm:pb-[max(1rem,var(--window-controls-top,0px))]',
      )}
      onMouseDown={(event) => {
        const target = event.target as Node;
        if (
          event.currentTarget.contains(target) &&
          !cardRef.current?.contains(target)
        ) {
          event.preventDefault();
        }
      }}
      {...backdropPress}>
      <div
        ref={scrimRef}
        className={cn(
          'absolute inset-0 bg-overlay',
          (leaving || windowPage) && 'opacity-0',
        )}
        aria-hidden="true"
      />
      {dismissible && !bare && !phonePage && !coversTabBar ? (
        <TabBarScrim />
      ) : null}
      {leaving ? (
        <div
          role="status"
          data-slot="dialog-leaving"
          className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <span className="inline-flex h-[32px] items-center gap-[8px] rounded-full bg-popover px-[12px] text-[12.5px] text-foreground shadow-panel-md">
            <Spinner className="size-[14px] text-info" />
            Closing the page…
          </span>
        </div>
      ) : null}
      <div
        ref={cardRef}
        tabIndex={-1}
        inert={leaving}
        onKeyDown={trapCardTab}
        onInput={(event) => {
          if (isTypedInput(event.target)) {
            typedRef.current.add(
              wordsHolderOf(event.target as Element, event.currentTarget),
            );
          }
        }}
        className={cn(
          // A flex COLUMN capped at the window, so the header stays put and the
          // body takes exactly the room that is left. It used to be an
          // auto-height card over a body capped at `70vh`, which is a guess
          // about the window rather than a measurement of it: a card whose
          // content wanted more than that got a scrollbar of its own on top of
          // whatever already scrolled inside it — two bars side by side in the
          // session picker — while the space between `70vh` and the real window
          // edge went unused, so the list showed fewer rows than it could.
          'relative z-10 flex max-h-full w-full max-w-[400px] animate-fade-in flex-col rounded-dialog border border-border bg-background shadow-panel-md outline-none [animation-duration:var(--motion-panel)]',
          fullScreen && 'h-full max-w-none rounded-none border-0 shadow-none',
          bare && 'border-0 bg-transparent',
          leaving && 'pointer-events-none opacity-0',
          className,
          sheet &&
            'max-h-[min(100%,85dvh)] max-w-none animate-sheet-in-up rounded-t-sheet rounded-b-none border-0 bg-card shadow-none',
          sheet && !tabBarShown && 'pb-[env(safe-area-inset-bottom)]',
        )}
        onClick={(event) => event.stopPropagation()}>
        {sheet ? (
          <span
            aria-hidden="true"
            data-slot="dialog-sheet-grip"
            className="mx-auto mt-[8px] h-[4px] w-[36px] shrink-0 rounded-[2px] bg-hint/50"
          />
        ) : null}
        <div
          inert={bare}
          className={cn(
            'flex shrink-0 items-center justify-between gap-[8px] border-b border-border',
            fullScreen &&
              'pt-[max(0.375rem,env(safe-area-inset-top))] pr-[max(0.5rem,env(safe-area-inset-right))] pb-[6px] pl-[max(1.25rem,env(safe-area-inset-left),var(--window-controls-inset,0px))]',
            phonePage &&
              'min-h-[56px] justify-start gap-[4px] pl-[max(2px,env(safe-area-inset-left))]',
            windowPage &&
              cn(
                'min-h-[46px] justify-start gap-[6px] py-0 pr-[12px]',
                pageBox !== null && 'pl-[10px]',
              ),
            viewer && !fullScreen && 'py-[6px] pr-[8px] pl-[20px]',
            !isViewer && 'min-h-[48px] py-[8px] pr-[10px] pl-[18px]',
            bare && 'hidden',
            sheet && 'min-h-0 border-b-0 px-[16px] pt-[16px] pb-0',
          )}>
          {phonePage || windowPage ? closeButton : null}
          {/* `min-w-0` so a long title (an image viewer's file path) can be
              truncated or wrapped by the title node itself — a flex item
              defaults to `min-width: auto`, which refuses to shrink below its
              text and pushes the ✕ off the card instead.

              `flex-1` so the slot is the ROW rather than the width of its own
              text. A title is not always a string: the task panel puts its
              whole header in here — an identifier, Run task, and a run of
              icon-only controls it pushes to the far edge with `ml-auto` —
              and a shrink-to-fit slot leaves that `ml-auto` no free space to
              push into, so every one of them stayed hugging the left with the
              card's whole width empty beside them. REPORTED twice, the second
              time as "buttons still from left". It costs a plain string title
              nothing: text is left-aligned in its box either way, and the ✕
              was already at the edge through `justify-between`. */}
          <div
            id={titleId}
            data-slot="dialog-title"
            className={cn(
              'min-w-0 flex-1 type-page-header',
              sheet && 'text-[17px] leading-[22px]',
            )}>
            {title}
          </div>
          {phonePage || windowPage || sheet ? null : closeButton}
        </div>
        {fullScreen && !bare && pageBox === null ? (
          <CoveredAlertStrip modal />
        ) : null}
        {/* The body SCROLLS, so it clips: a picker inside it whose panel opens
            past an edge is cut, and `overflow-x: visible` cannot be restored on
            a box that scrolls vertically. Declaring it here is what lets every
            menu inside escape without the dialog's content knowing.

            `min-h-0 flex-1`, so it is the card's cap that decides the height
            and this box simply takes what is left. Content that fits still
            leaves the card its natural size — the body only becomes the
            scroller once the window is genuinely the constraint. A dialog whose
            content wants to manage its own scrolling (the session picker, which
            pins its search field above a scrolling list) makes its ROOT
            `h-full` and puts `overflow-y-auto` on the part that should move;
            this box then has nothing left to scroll and shows no second bar.

            `break-words` because a dialog routinely NAMES something the user
            did not choose the spelling of — a chat title, a folder, a path, an
            error the daemon composed — and any of those can be one unbreakable
            token. Reported against the delete confirm, whose chat title was a
            pasted URL: it ran straight off the card's right edge and was cut,
            so the sentence asking the user to confirm a destructive action was
            unreadable. Wrapping is the only answer that keeps it readable —
            this box already scrolls vertically, which forces the horizontal
            axis non-visible, so an overflowing line is CLIPPED rather than
            reachable. Set here, at the one box every dialog's content sits in,
            because the next long token will be in a different dialog.

            `break-word` rather than `anywhere`: it breaks a word only when the
            word alone cannot fit, so ordinary prose is untouched, and it leaves
            `white-space: pre` content (a code block) to scroll as it should. */}
        <MenuAnchorContext.Provider value="viewport">
          <div
            className={cn(
              'min-h-0 flex-1 overflow-y-auto break-words',
              !fullScreen && !sheet && 'rounded-b-dialog',
              !fullScreen &&
                !flush &&
                'px-[16px] pt-[12px] pb-[14px] text-[13px] leading-[1.5]',
              sheet && 'overscroll-y-contain',
            )}>
            <DialogTakesBackContext.Provider
              value={isViewer || takesBack || sheet}>
              <ViewerCloseContext.Provider
                value={isViewer && dismissible ? dismiss : null}>
                {children}
              </ViewerCloseContext.Provider>
            </DialogTakesBackContext.Provider>
          </div>
        </MenuAnchorContext.Provider>
      </div>
    </div>,
    document.body,
  );
  return (
    <>
      {dialog}
      {leaveAsked === null ? null : (
        <DialogLeaveQuestion
          loss={leaveAsked}
          onKeep={() => setLeaveAsked(null)}
          onLeave={() => {
            setLeaveAsked(null);
            close();
          }}
        />
      )}
    </>
  );
}
