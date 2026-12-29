import { useEffect, useLayoutEffect, useRef, useState } from 'react';

import { onTipsDismissed, useReportOverlayOpen } from './browser-occlusion';
import { MenuToggle, NavMenu } from './nav-menu';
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
import { type Point, POINTER_GRACE_MS, pointOf } from './use-pointer-grace';

/** How long the mouse lies still on the rail before the menu opens. */
export const OPEN_REST_MS = 400;
/** A hand holding the mouse still moves it by less than this. */
const STILL_PX = 4;
/** A press this soon after the menu came up, with the mouse still where it lay, was aimed at the tile it covered. */
export const TILE_PRESS_MS = 300;

interface Opened {
  by: 'mouse' | 'touch' | 'key';
  /** The section whose tile opened it. */
  tile: AppView | null;
  /** Where the mouse lay still. */
  restedAt: Point | null;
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

const movedFrom = (a: Point, b: Point): number =>
  Math.hypot(a.x - b.x, a.y - b.y);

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
  /** No title bar holds the menu's button, so it stands at the menu's foot. */
  footToggle?: boolean;
}

type DrawnMenuProps = MainMenuProps & {
  /** The item that had the keyboard, handed over as the menu and the rail take each other's place. */
  focused: React.RefObject<string | null>;
};

/**
 * The rail, and the whole menu over the page while it is wanted: once the mouse
 * lies still on the rail, on a tap, or on →. A mouse that passes or presses a
 * tile opens nothing.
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
  const rest = useRef<{
    at: Point;
    timer: ReturnType<typeof setTimeout>;
  } | null>(null);
  const leaving = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mouse = useRef<Point | null>(null);
  /** Set where the mouse pressed a tile or closed the menu: it opens none until it leaves the rail. */
  const quietAt = useRef<Point | null>(null);
  const touched = useRef(false);
  const shownAt = useRef(0);
  /** The tile that takes the keyboard back once the menu is gone. */
  const refocus = useRef<string | null>(null);

  const stopRest = useLatestCallback((): void => {
    clearTimeout(rest.current?.timer);
    rest.current = null;
  }, []);
  const stay = useLatestCallback((): void => {
    if (leaving.current !== null) {
      clearTimeout(leaving.current);
      leaving.current = null;
    }
  }, []);

  const open = useLatestCallback(
    (by: Opened['by'], tile: AppView | null): void => {
      const restedAt = rest.current?.at ?? null;
      stopRest();
      if (rail.current === null) {
        return;
      }
      const held = rail.current.contains(document.activeElement)
        ? document.activeElement?.closest<HTMLElement>('[data-nav]')
        : null;
      setOpened({
        by,
        tile,
        restedAt,
        focus: by === 'key' ? tile : (held?.dataset.nav ?? null),
        box: boxOf(rail.current),
      });
    },
    [stopRest],
  );

  const close = useLatestCallback((): void => {
    stay();
    const held = document.activeElement?.closest<HTMLElement>(
      '[data-nav], [data-nav-fold]',
    );
    const name = held?.dataset.nav ?? held?.dataset.navFold;
    if (name !== undefined && menu.current?.contains(held ?? null)) {
      refocus.current = name === 'toggle' ? name : sectionOf(name as AppView);
    }
    const box = rail.current?.getBoundingClientRect();
    const at = mouse.current;
    quietAt.current =
      box !== undefined && at !== null && at.x < box.right ? at : null;
    setOpened(null);
  }, [stay]);

  const isOpen = opened !== null;
  const openedBy = opened?.by;
  const openedFocus = opened?.focus ?? null;
  useReportOverlayOpen(isOpen, openedBy === 'mouse' ? 'tip' : 'overlay');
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
      shownAt.current = Date.now();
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
  // Read off the pointer's place: a menu that came up under a mouse lying still
  // gets no enter, and so no leave once the mouse goes.
  useEffect(() => {
    if (openedBy !== 'mouse') {
      return;
    }
    const leave = (): void => {
      mouse.current = null;
      leaving.current ??= setTimeout(close, POINTER_GRACE_MS);
    };
    const follow = (event: PointerEvent): void => {
      if (event.pointerType !== 'mouse') {
        return;
      }
      if (menu.current?.contains(event.target as Node)) {
        mouse.current = pointOf(event);
        stay();
      } else {
        leave();
      }
    };
    const page = document.documentElement;
    // The in-app browser's page keeps the keyboard under a menu opened by mouse.
    const dropKeys = onTipsDismissed(close);
    document.addEventListener('pointermove', follow);
    // A frame takes the moves over it, and is entered all the same.
    document.addEventListener('pointerover', follow);
    page.addEventListener('pointerleave', leave);
    return () => {
      dropKeys();
      document.removeEventListener('pointermove', follow);
      document.removeEventListener('pointerover', follow);
      page.removeEventListener('pointerleave', leave);
    };
  }, [openedBy, close, stay]);
  useEffect(
    () => () => {
      stopRest();
      stay();
    },
    [stopRest, stay],
  );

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
        onPointerEnter={(event) => {
          const from = quietAt.current;
          if (from !== null && movedFrom(from, pointOf(event)) >= STILL_PX) {
            quietAt.current = null;
          }
        }}
        onPointerMove={(event) => {
          if (event.pointerType !== 'mouse') {
            return;
          }
          const at = pointOf(event);
          mouse.current = at;
          if (event.buttons !== 0 || quietAt.current !== null || isOpen) {
            stopRest();
            return;
          }
          if (
            rest.current !== null &&
            movedFrom(rest.current.at, at) < STILL_PX
          ) {
            return;
          }
          stopRest();
          const tile = tileAt(event.target);
          rest.current = {
            at,
            timer: setTimeout(() => open('mouse', tile), OPEN_REST_MS),
          };
        }}
        onPointerLeave={() => {
          stopRest();
          if (!isOpen) {
            mouse.current = null;
            quietAt.current = null;
          }
        }}
        onPointerDownCapture={(event) => {
          stopRest();
          touched.current = event.pointerType !== 'mouse';
          if (!touched.current) {
            quietAt.current = pointOf(event);
          }
        }}
        onClickCapture={(event) => {
          const tile = tileAt(event.target);
          if (touched.current && tile !== null) {
            event.preventDefault();
            event.stopPropagation();
            open('touch', tile);
          }
          touched.current = false;
        }}
        onKeyDown={(event) => {
          const tile = tileAt(event.target);
          if (
            event.key === 'ArrowRight' &&
            tile !== null &&
            !(event.metaKey || event.ctrlKey || event.altKey || event.shiftKey)
          ) {
            event.preventDefault();
            open('key', tile);
          }
        }}>
        <NavRail
          view={view}
          onNavigate={onNavigate}
          counts={counts}
          details={details}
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
          onClickCapture={(event) => {
            const { tile, restedAt } = opened;
            if (
              tile !== null &&
              restedAt !== null &&
              event.detail !== 0 &&
              Date.now() - shownAt.current < TILE_PRESS_MS &&
              movedFrom(restedAt, pointOf(event)) < STILL_PX
            ) {
              event.preventDefault();
              event.stopPropagation();
              go(tile);
            }
          }}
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
