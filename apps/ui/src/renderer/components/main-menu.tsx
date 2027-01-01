import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { useReportOverlayOpen } from './browser-occlusion';
import { MenuLogo, MenuToggle, NavMenu } from './nav-menu';
import {
  type AppView,
  type NavCounts,
  type NavDetails,
  NavRail,
  sectionOf,
} from './nav-rail';
import { pushEscapeLayer } from './ui/escape-layers';
import { closeOnFrameFocus } from './ui/frame-focus';
import { showInTopLayer, TOP_LAYER_PANEL } from './ui/top-layer';
import { cn } from './ui/utils';
import { useLatestCallback } from './use-latest-callback';
import { useFocusOverSwap } from './use-main-menu';

interface Opened {
  /** The item that takes the keyboard from the rail under the menu. */
  focus: string | null;
  /** The rail's own place in the window, which the menu covers. */
  box: Box;
}

interface Box {
  left: number;
  top: number;
  height: number;
}

function boxOf(element: HTMLElement): Box {
  const { left, top, height } = element.getBoundingClientRect();
  return { left, top, height };
}

function tileAt(target: EventTarget): AppView | null {
  const name =
    target instanceof Element
      ? target.closest<HTMLElement>('[data-nav]')?.dataset.nav
      : undefined;
  return name === undefined || name === 'toggle' ? null : (name as AppView);
}

export interface MainMenuProps {
  view: AppView;
  onNavigate: (view: AppView) => void;
  /** What waits on the user, by page. */
  counts?: NavCounts;
  details?: NavDetails;
  /** Keeps the menu open beside the page, or folds it to the rail. */
  onToggle: () => void;
  /** No title bar is drawn: the logo heads the menu and its button stands at the foot. */
  footToggle?: boolean;
}

type DrawnMenuProps = MainMenuProps & {
  /** The item that had the keyboard, handed over as the menu and the rail take each other's place. */
  focused: React.RefObject<string | null>;
};

/**
 * The rail, and the whole menu over the page while it is wanted: on a tap, or
 * on →. A mouse opens nothing: it lights a tile and presses it.
 */
function RailMenu({
  view,
  onNavigate,
  counts,
  details,
  onToggle,
  footToggle = false,
  focused,
}: DrawnMenuProps): React.JSX.Element {
  useFocusOverSwap(focused);
  const [opened, setOpened] = useState<Opened | null>(null);
  const rail = useRef<HTMLDivElement | null>(null);
  const menu = useRef<HTMLDivElement | null>(null);
  const touched = useRef(false);
  /** The tile that takes the keyboard back once the menu is gone. */
  const refocus = useRef<string | null>(null);

  const open = useLatestCallback((): void => {
    if (rail.current === null) {
      return;
    }
    const held = rail.current.contains(document.activeElement)
      ? document.activeElement?.closest<HTMLElement>('[data-nav]')
      : null;
    setOpened({
      focus: held?.dataset.nav ?? null,
      box: boxOf(rail.current),
    });
  }, []);

  const close = useLatestCallback((): void => {
    const held = document.activeElement?.closest<HTMLElement>(
      '[data-nav], [data-nav-fold]',
    );
    const name = held?.dataset.nav ?? held?.dataset.navFold;
    if (name !== undefined && menu.current?.contains(held ?? null)) {
      refocus.current = name === 'toggle' ? name : sectionOf(name as AppView);
    }
    setOpened(null);
  }, []);

  const isOpen = opened !== null;
  const openedFocus = opened?.focus ?? null;
  useReportOverlayOpen(isOpen);
  useLayoutEffect(() => {
    const focusIn = (host: HTMLElement | null, name: string | null): void =>
      name === null
        ? undefined
        : host
            ?.querySelector<HTMLElement>(`[data-nav="${name}"]`)
            ?.focus({ preventScroll: true });
    if (!isOpen) {
      focusIn(rail.current, refocus.current);
      refocus.current = null;
    } else if (menu.current !== null) {
      showInTopLayer(menu.current);
      focusIn(menu.current, openedFocus);
    }
  }, [isOpen, openedFocus]);
  useEffect(() => {
    if (!isOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent): void => {
      if (!menu.current?.contains(event.target as Node)) {
        close();
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', close);
    const dropLayer = pushEscapeLayer({ close, surface: () => menu.current });
    const dropFrameFocus = closeOnFrameFocus(menu, close);
    // An alert strip that comes or goes above moves the rail alone.
    const place = new ResizeObserver(() => {
      if (rail.current !== null) {
        const box = boxOf(rail.current);
        setOpened((current) => current && { ...current, box });
      }
    });
    if (rail.current !== null) {
      place.observe(rail.current);
    }
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', close);
      dropLayer();
      dropFrameFocus();
      place.disconnect();
    };
  }, [isOpen, close]);

  const go = (next: AppView): void => {
    close();
    onNavigate(next);
  };
  const toggle = (inMenu: boolean): React.JSX.Element | undefined =>
    footToggle ? (
      <MenuToggle
        wide={false}
        named={inMenu}
        onToggle={onToggle}
        place="foot"
      />
    ) : undefined;

  return (
    <>
      <div
        ref={rail}
        className="flex"
        inert={isOpen}
        onPointerDownCapture={(event) => {
          touched.current = event.pointerType !== 'mouse';
        }}
        onClickCapture={(event) => {
          if (touched.current && tileAt(event.target) !== null) {
            event.preventDefault();
            event.stopPropagation();
            open();
          }
          touched.current = false;
        }}
        onKeyDown={(event) => {
          if (
            event.key === 'ArrowRight' &&
            tileAt(event.target) !== null &&
            !(event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
          ) {
            event.preventDefault();
            open();
          }
        }}>
        <NavRail
          view={view}
          onNavigate={onNavigate}
          counts={counts}
          details={details}
          head={footToggle ? <MenuLogo wide={false} /> : undefined}
          foot={toggle(false)}
        />
      </div>
      {opened === null ? null : (
        <div
          ref={menu}
          popover="manual"
          data-slot="menu-over"
          data-covers-browser=""
          style={opened.box}
          className={cn(
            TOP_LAYER_PANEL,
            'fixed z-50 flex animate-menu-over-in overflow-visible border-0 bg-window shadow-panel-lg',
          )}
          onBlur={(event) => {
            if (
              event.relatedTarget !== null &&
              !event.currentTarget.contains(event.relatedTarget)
            ) {
              close();
            }
          }}>
          <NavMenu
            label="Main menu"
            view={view}
            onNavigate={go}
            counts={counts}
            details={details}
            head={footToggle ? <MenuLogo wide /> : undefined}
            foot={toggle(true)}
          />
        </div>
      )}
    </>
  );
}

function WideMenu({
  view,
  onNavigate,
  counts,
  details,
  onToggle,
  footToggle,
  focused,
}: DrawnMenuProps): React.JSX.Element {
  useFocusOverSwap(focused);
  return (
    <NavMenu
      view={view}
      onNavigate={onNavigate}
      counts={counts}
      details={details}
      head={footToggle === true ? <MenuLogo wide /> : undefined}
      foot={
        footToggle === true ? (
          <MenuToggle wide named onToggle={onToggle} place="foot" />
        ) : undefined
      }
    />
  );
}

/** The app's main menu: kept open beside the page, or the rail that opens it over the page. */
export function MainMenu({
  wide,
  ...props
}: MainMenuProps & { wide: boolean }): React.JSX.Element {
  const focused = useRef<string | null>(null);
  return wide ? (
    <WideMenu {...props} focused={focused} />
  ) : (
    <RailMenu {...props} focused={focused} />
  );
}
