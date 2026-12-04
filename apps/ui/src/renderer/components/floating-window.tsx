import { cva } from 'class-variance-authority';
import { Maximize2, Minimize2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { useBottomTabBarShown } from './bottom-tab-bar';
import { Button } from './ui/button';
import { hasEscapeLayer } from './ui/escape-layers';
import { cn } from './ui/utils';
import { useElementSize } from './use-element-size';
import { type GesturePress, usePointerGesture } from './use-pointer-gesture';

export interface WindowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowBounds {
  width: number;
  height: number;
}

export type WindowEdge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';

const EDGES: readonly WindowEdge[] = [
  'n',
  's',
  'e',
  'w',
  'ne',
  'nw',
  'se',
  'sw',
];

export const WINDOW_MIN_SIZE = { width: 320, height: 240 } as const;

/** The window's head, in pixels. */
export const WINDOW_HEAD_HEIGHT = 44;

/** The gap a window keeps from its bounds when it first opens. */
const WINDOW_MARGIN = 16;

function within(value: number, low: number, high: number): number {
  return Math.max(low, Math.min(value, Math.max(low, high)));
}

/** `rect` made to fit `bounds`: never smaller than the least a window may be, never past an edge. */
export function clampWindow(
  rect: WindowRect,
  bounds: WindowBounds,
): WindowRect {
  const width = within(
    rect.width,
    Math.min(WINDOW_MIN_SIZE.width, bounds.width),
    bounds.width,
  );
  const height = within(
    rect.height,
    Math.min(WINDOW_MIN_SIZE.height, bounds.height),
    bounds.height,
  );
  return {
    x: within(rect.x, 0, bounds.width - width),
    y: within(rect.y, 0, bounds.height - height),
    width,
    height,
  };
}

/** Where a window opens when its caller names no place: its bounds' bottom-right corner. */
export function cornerWindow(
  bounds: WindowBounds,
  size: { width: number; height: number },
  inset: { right: number; bottom: number } = {
    right: WINDOW_MARGIN,
    bottom: WINDOW_MARGIN,
  },
): WindowRect {
  return clampWindow(
    {
      x: bounds.width - size.width - inset.right,
      y: bounds.height - size.height - inset.bottom,
      width: size.width,
      height: size.height,
    },
    bounds,
  );
}

/** The rect a drag of `edge` by `delta` leaves the window at, held inside `bounds`. */
export function resizeWindow(
  origin: WindowRect,
  edge: WindowEdge,
  delta: { dx: number; dy: number },
  bounds: WindowBounds,
): WindowRect {
  let { x, y, width, height } = origin;
  if (edge.includes('e')) {
    width = within(
      origin.width + delta.dx,
      WINDOW_MIN_SIZE.width,
      bounds.width - origin.x,
    );
  }
  if (edge.includes('s')) {
    height = within(
      origin.height + delta.dy,
      WINDOW_MIN_SIZE.height,
      bounds.height - origin.y,
    );
  }
  if (edge.includes('w')) {
    const right = origin.x + origin.width;
    x = within(origin.x + delta.dx, 0, right - WINDOW_MIN_SIZE.width);
    width = right - x;
  }
  if (edge.includes('n')) {
    const bottom = origin.y + origin.height;
    y = within(origin.y + delta.dy, 0, bottom - WINDOW_MIN_SIZE.height);
    height = bottom - y;
  }
  return { x, y, width, height };
}

const edgeVariants = cva('absolute z-10 touch-none select-none', {
  variants: {
    edge: {
      n: 'inset-x-3 top-0 h-1.5 cursor-ns-resize',
      s: 'inset-x-3 bottom-0 h-1.5 cursor-ns-resize',
      e: 'inset-y-3 right-0 w-1.5 cursor-ew-resize',
      w: 'inset-y-3 left-0 w-1.5 cursor-ew-resize',
      ne: 'top-0 right-0 size-3 cursor-nesw-resize',
      nw: 'top-0 left-0 size-3 cursor-nwse-resize',
      se: 'right-0 bottom-0 size-3 cursor-nwse-resize',
      sw: 'bottom-0 left-0 size-3 cursor-nesw-resize',
    } satisfies Record<WindowEdge, string>,
  },
});

type WindowGesture =
  | {
      kind: 'move';
      origin: WindowRect;
    }
  | {
      kind: 'resize';
      edge: WindowEdge;
      origin: WindowRect;
    };

function HeadButton({
  label,
  title,
  slot,
  onClick,
  children,
}: {
  label: string;
  title: string;
  slot: string;
  onClick: () => void;
  children: React.ReactNode;
}): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      data-slot={slot}
      aria-label={label}
      title={title}
      className="shrink-0 text-muted-foreground hover:text-foreground pointer-coarse:size-[44px] [&_svg]:size-3.5"
      onPointerDown={(event) => event.stopPropagation()}
      onClick={onClick}>
      {children}
    </Button>
  );
}

/**
 * A window over a page: moved by its head, resized from any edge or corner,
 * maximised to fill the page and restored, and closed from its head or Escape.
 * It stands inside the nearest positioned ancestor, which it never leaves,
 * and is drawn again inside it when that shrinks. Closed, it stays mounted and
 * hidden, so what it holds keeps its state. On a phone it covers the screen
 * down to the tab bar, the app's header included, reaching the bottom edge
 * only while the keyboard has put the bar aside, and hides with its page.
 */
export function FloatingWindow({
  label,
  title,
  open,
  phone = false,
  initialRect,
  titleAside,
  actions,
  onClose,
  onEscape = onClose,
  children,
  slot = 'floating-window',
  headHeight = WINDOW_HEAD_HEIGHT,
  zIndex,
  onActivate,
  onPlaced,
  resetSignal = 0,
  focusSignal,
}: {
  label: string;
  title: React.ReactNode;
  open: boolean;
  phone?: boolean;
  /** Where the window first opens, given its bounds; its bottom-right corner when absent. */
  initialRect?: (bounds: WindowBounds) => WindowRect;
  /** Drawn after the title in the head: a state, a count. */
  titleAside?: React.ReactNode;
  /** Controls drawn in the head before maximise and close. */
  actions?: React.ReactNode;
  onClose: () => void;
  /** What Escape pressed inside the window does; closing it when absent. */
  onEscape?: () => void;
  children: React.ReactNode;
  slot?: string;
  /** The head's height in pixels; the window's own default when absent. */
  headHeight?: number;
  /** The stacking order among the page's windows; the default layer when absent. */
  zIndex?: number;
  /** Called when the user presses inside the window, before it takes the press. */
  onActivate?: () => void;
  /** Called with the rect a move or resize leaves the window at. */
  onPlaced?: (rect: WindowRect) => void;
  /** Each change puts the window back at its initial rect, forgetting where the user left it. */
  resetSignal?: number;
  /** Each value moves the keyboard into the window once it is on show, the first one included. */
  focusSignal?: number;
}): React.JSX.Element {
  const [measure, measuredBounds] = useElementSize();
  const [bounds, setBounds] = useState(measuredBounds);
  if (
    measuredBounds !== bounds &&
    measuredBounds.width > 0 &&
    measuredBounds.height > 0
  ) {
    setBounds(measuredBounds);
  }
  const [placed, setPlaced] = useState<WindowRect | null>(null);
  const [draft, setDraft] = useState<WindowRect | null>(null);
  const [maximised, setMaximised] = useState(false);
  const [moving, setMoving] = useState(false);
  const [seenReset, setSeenReset] = useState(resetSignal);
  if (resetSignal !== seenReset) {
    setSeenReset(resetSignal);
    setPlaced(null);
    setMaximised(false);
  }
  const tabBarShown = useBottomTabBarShown();
  const measured = bounds.width > 0 && bounds.height > 0;
  const start =
    placed ??
    (measured
      ? (initialRect?.(bounds) ??
        cornerWindow(bounds, {
          width: Math.min(480, bounds.width - WINDOW_MARGIN * 2),
          height: Math.min(640, bounds.height - WINDOW_MARGIN * 2),
        }))
      : null);
  const rect = start === null ? null : clampWindow(draft ?? start, bounds);
  const shown = phone
    ? null
    : maximised
      ? { x: 0, y: 0, width: bounds.width, height: bounds.height }
      : rect;

  const section = useRef<HTMLElement>(null);
  const focusedSignal = useRef<number | undefined>(undefined);
  const onShow = open && (phone || shown !== null);
  useEffect(() => {
    if (
      focusSignal === undefined ||
      !onShow ||
      focusedSignal.current === focusSignal
    ) {
      return;
    }
    focusedSignal.current = focusSignal;
    section.current?.focus({ preventScroll: true });
  }, [focusSignal, onShow]);

  const followed = useRef<WindowRect | null>(null);
  const pointer = usePointerGesture<WindowGesture>({
    onFollow: ({ data, start }, at) => {
      const delta = { dx: at.x - start.x, dy: at.y - start.y };
      const next =
        data.kind === 'move'
          ? {
              ...data.origin,
              x: data.origin.x + delta.dx,
              y: data.origin.y + delta.dy,
            }
          : resizeWindow(data.origin, data.edge, delta, bounds);
      followed.current = next;
      setDraft(next);
    },
    onEnd: () => {
      const next = followed.current;
      followed.current = null;
      setMoving(false);
      setDraft(null);
      if (next !== null) {
        const at = clampWindow(next, bounds);
        setPlaced(at);
        onPlaced?.(at);
      }
    },
  });
  const begin = (
    press: GesturePress,
    make: (origin: WindowRect) => WindowGesture,
  ): void => {
    if (phone || maximised || rect === null) {
      return;
    }
    const data = make(rect);
    if (pointer(press, data)) {
      setMoving(data.kind === 'move');
    }
  };

  return (
    <div
      ref={measure}
      hidden={!open}
      data-slot={`${slot}-bounds`}
      style={zIndex === undefined ? undefined : { zIndex }}
      className={cn(
        'pointer-events-none overflow-hidden',
        phone
          ? cn(
              'fixed inset-x-0 top-0 z-50',
              tabBarShown ? 'bottom-tab-bar' : 'bottom-0',
            )
          : 'absolute inset-0 z-30',
      )}>
      <section
        ref={section}
        role="region"
        aria-label={label}
        tabIndex={focusSignal === undefined ? undefined : -1}
        data-slot={slot}
        data-state={maximised ? 'maximised' : 'open'}
        data-phone={phone || undefined}
        onPointerDownCapture={onActivate}
        onKeyDown={(event) => {
          if (
            event.key === 'Escape' &&
            !event.defaultPrevented &&
            !hasEscapeLayer() &&
            event.currentTarget.contains(event.target as Node)
          ) {
            onEscape();
          }
        }}
        className={cn(
          'pointer-events-auto flex flex-col overflow-hidden bg-card outline-none',
          phone
            ? 'absolute inset-0 pt-[env(safe-area-inset-top)] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)]'
            : 'absolute rounded-card border border-border shadow-panel-lg',
          phone && !tabBarShown && 'pb-[env(safe-area-inset-bottom)]',
          !phone && shown === null && 'invisible',
          // Only while moving: a layer of its own makes the window the containing block of the fixed menus and dialogs inside it.
          moving && 'will-change-transform',
        )}
        style={
          shown === null
            ? undefined
            : {
                left: shown.x,
                top: shown.y,
                width: shown.width,
                height: shown.height,
              }
        }>
        <header
          data-slot={`${slot}-head`}
          className={cn(
            'flex shrink-0 items-center gap-1 border-b border-border pr-1.5 pl-3',
            !phone && !maximised && 'cursor-grab touch-none select-none',
          )}
          style={{ height: headHeight }}
          onPointerDown={(event) =>
            begin(event, (origin) => ({ kind: 'move', origin }))
          }
          onDoubleClick={() => {
            if (!phone) {
              setMaximised((now) => !now);
            }
          }}>
          <div className="flex min-w-0 flex-1 items-center gap-2 text-sm font-semibold">
            {title}
            {titleAside}
          </div>
          <div
            className="flex shrink-0 items-center gap-0.5"
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}>
            {actions}
          </div>
          {phone ? null : (
            <HeadButton
              slot={`${slot}-maximise`}
              label={maximised ? `Restore ${label}` : `Maximise ${label}`}
              title={maximised ? 'Restore' : 'Maximise'}
              onClick={() => setMaximised((now) => !now)}>
              {maximised ? (
                <Minimize2 aria-hidden="true" />
              ) : (
                <Maximize2 aria-hidden="true" />
              )}
            </HeadButton>
          )}
          <HeadButton
            slot={`${slot}-close`}
            label={`Close ${label}`}
            title="Close"
            onClick={onClose}>
            <X aria-hidden="true" />
          </HeadButton>
        </header>
        <div
          data-slot={`${slot}-body`}
          className="relative flex min-h-0 flex-1 flex-col">
          {children}
        </div>
        {phone || maximised
          ? null
          : EDGES.map((edge) => (
              <div
                key={edge}
                aria-hidden
                data-slot={`${slot}-resize`}
                data-edge={edge}
                className={edgeVariants({ edge })}
                onPointerDown={(event) =>
                  begin(event, (origin) => ({ kind: 'resize', edge, origin }))
                }
              />
            ))}
      </section>
    </div>
  );
}
