import { useLeaveWindows } from '../use-leave-windows';
import { navAnnouncement, NavCount } from './nav-count';
import {
  type AppView,
  NAV_ITEMS,
  type NavCounts,
  type NavDetails,
  sectionOf,
  sectionWaits,
} from './nav-rail';
import { cn } from './ui/utils';
import {
  afterPhoneBackSettles,
  forgetSheetSteps,
  pushViewOverPage,
} from './use-phone-back-entry';
import {
  useKeyboardTakenHeight,
  useSoftKeyboardOpen,
} from './use-soft-keyboard-open';

/** Whether the phone's tab bar is in sight: it steps aside while the on-screen keyboard is up. */
export function useBottomTabBarShown(): boolean {
  return !useSoftKeyboardOpen();
}

/**
 * `null` while the bar is in sight; else the px the window has given the
 * keyboard. The bar, out of sight, keeps the rest of its height, so a field
 * above it never drops as the window shrinks, nor rises early as it grows back.
 */
export function useHeldTabBar(): number | null {
  const shown = useBottomTabBarShown();
  const taken = useKeyboardTakenHeight();
  return shown && taken === 0 ? null : taken;
}

/** Carries `useHeldTabBar` to the classes that size what is left of the bar. */
export function heldTabBarStyle(
  held: number | null,
): React.CSSProperties | undefined {
  return held === null
    ? undefined
    : ({ '--keyboard-taken': `${held}px` } as React.CSSProperties);
}

/** The bottom edge of a phone surface that ends above the bar, or above what the keyboard has left of it. */
export function aboveTabBarClass(held: number | null): string {
  return held === null
    ? 'max-sm:bottom-tab-bar'
    : 'max-sm:bottom-[max(0px,calc(var(--tab-bar-height)-var(--keyboard-taken)))]';
}

/**
 * A modal layer's scrim over the tab bar under it, drawn inside the layer's
 * own box, which ends at the bar: the bar reads as under the layer yet stays
 * pressable, since a tab press closes the layers above it.
 */
export function TabBarScrim({
  className,
}: {
  className?: string;
}): React.JSX.Element {
  return (
    <div
      aria-hidden="true"
      data-slot="tab-bar-scrim"
      className={cn(
        'pointer-events-none absolute inset-x-0 top-full h-tab-bar bg-overlay sm:hidden',
        className,
      )}
    />
  );
}

/**
 * The phone's main navigation: the app's five sections along the bottom edge.
 * Drawn only below `sm`, where the rail has no room, on every page; the shell
 * puts it out of sight while the on-screen keyboard is up.
 */
export function BottomTabBar({
  view,
  onNavigate,
  className,
  held = null,
  counts = {},
  details = {},
}: {
  view: AppView;
  onNavigate: (view: AppView) => void;
  className?: string;
  /** From `useHeldTabBar`: out of sight and out of reach. */
  held?: number | null;
  counts?: NavCounts;
  details?: NavDetails;
}): React.JSX.Element {
  const current = sectionOf(view);
  const { leaveFor, noteFocus, question } = useLeaveWindows<AppView>({
    navSlot: 'bottom-tab-bar',
    onLeave: (to) => {
      forgetSheetSteps();
      afterPhoneBackSettles(() => {
        // A press that goes back to the list of the view on show opens no view over it.
        if (to !== current) {
          pushViewOverPage();
        }
        onNavigate(to);
      });
    },
  });
  return (
    <>
      <nav
        aria-label="Main"
        data-slot="bottom-tab-bar"
        data-held={held === null ? undefined : ''}
        style={heldTabBarStyle(held)}
        className={cn(
          'flex h-tab-bar shrink-0 items-stretch border-t border-border bg-sidebar sm:hidden',
          // Seen until the keyboard covers it, so it reads as the page's ground.
          held !== null &&
            'h-[max(0px,calc(var(--tab-bar-height)-var(--keyboard-taken)))] overflow-hidden border-t-0 bg-background',
          className,
        )}>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = current === item.view;
          const { count, detail } = sectionWaits(item.view, counts, details);
          const quiet = item.quiet === true;
          return (
            <button
              key={item.view}
              type="button"
              aria-label={navAnnouncement(item.label, count, detail)}
              title={navAnnouncement(item.label, 0, detail)}
              aria-current={active ? 'page' : undefined}
              data-tab={item.view}
              onPointerDown={noteFocus}
              onClick={() => leaveFor(item.view)}
              className={cn(
                'relative flex min-w-0 flex-1 flex-col items-center justify-center gap-[3px] pb-[env(safe-area-inset-bottom)] text-[11px] leading-[13px] font-medium outline-none transition-colors duration-fast ease-standard focus-visible:bg-accent',
                active ? 'text-foreground' : 'text-muted-foreground',
                held !== null && 'invisible',
              )}>
              <Icon
                aria-hidden="true"
                className={cn('size-[23px] shrink-0', active && 'text-primary')}
              />
              <span aria-hidden="true" className="max-w-full truncate px-[2px]">
                {item.label}
              </span>
              {count > 0 ? (
                <NavCount
                  count={count}
                  quiet={quiet}
                  className={
                    quiet
                      ? 'top-[7px] right-[calc(50%-16px)]'
                      : 'top-[4px] left-[calc(50%+4px)]'
                  }
                />
              ) : null}
            </button>
          );
        })}
      </nav>
      {question}
    </>
  );
}
