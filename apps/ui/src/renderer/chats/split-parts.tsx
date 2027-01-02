import { PanelLeft, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { useReportOverlayOpen } from '../components/browser-occlusion';
import { PanelResizeHandle } from '../components/panel-resize';
import { Button } from '../components/ui/button';
import { cn } from '../components/ui/utils';
import { useLatestCallback } from '../components/use-latest-callback';
import { HALF_MIN_PX, leftHalfOf } from './split-room';

export const OPEN_TO_THE_SIDE = 'Open to the side';

export const CLOSE_HALF = 'Close this half';

/** What a half's header takes while two are open. */
export interface HalfHeader {
  /** The keys go to this half. */
  active: boolean;
  onClose: () => void;
}

/** Closes one half, at the end of its header. */
export function CloseHalfButton({
  onClose,
}: {
  onClose: () => void;
}): React.JSX.Element {
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      data-slot="close-half"
      title={CLOSE_HALF}
      aria-label={CLOSE_HALF}
      onClick={onClose}
      className="size-[28px] shrink-0 rounded-md">
      <X aria-hidden="true" className="size-[16px]" />
    </Button>
  );
}

/** The straight bar over the header of the half the keys go to. */
export function ActiveHalfBar(): React.JSX.Element {
  return (
    <span
      aria-hidden="true"
      data-slot="active-half-bar"
      className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[2px] bg-primary"
    />
  );
}

/** The header of a half whose content draws none of its own. */
export function HalfHead({
  title,
  half,
  onShowList,
}: {
  title: string;
  half: HalfHeader;
  /** The chat list's way back, while it is folded and this half stands next to it. */
  onShowList?: () => void;
}): React.JSX.Element {
  return (
    <header
      data-slot="half-head"
      className={cn(
        'flex h-[46px] shrink-0 items-center gap-[10px] border-b border-border pr-[12px]',
        onShowList === undefined ? 'pl-[20px]' : 'pl-[8px]',
      )}>
      {onShowList === undefined ? null : (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          title="Show chats"
          aria-label="Show chats"
          onClick={onShowList}
          className="size-[28px] shrink-0 rounded-md">
          <PanelLeft aria-hidden="true" className="size-[16px]" />
        </Button>
      )}
      <h2
        className={cn(
          'min-w-0 flex-1 truncate text-[14px] font-semibold',
          half.active ? 'text-foreground' : 'text-muted-foreground',
        )}>
        {title}
      </h2>
      <CloseHalfButton onClose={half.onClose} />
    </header>
  );
}

export interface StripHalf {
  title: string;
  shown: boolean;
  /** It waits on the user. */
  asks: boolean;
  onShow: () => void;
}

/** Both names while only one half has room: the other one is a press away. */
export function HalvesStrip({
  halves,
  style,
}: {
  halves: readonly StripHalf[];
  style?: React.CSSProperties;
}): React.JSX.Element {
  return (
    <nav
      aria-label="Open chats"
      data-slot="halves-strip"
      style={style}
      className="flex min-w-0 shrink-0 gap-[4px] border-b border-border px-[12px] py-[6px]">
      {halves.map(({ title, shown, asks, onShow }, at) => (
        <button
          key={at === 0 ? 'left' : 'right'}
          type="button"
          aria-current={shown ? true : undefined}
          title={title}
          onClick={onShow}
          className={cn(
            'flex h-[28px] min-w-0 flex-1 cursor-pointer items-center gap-[6px] rounded-md px-[10px] text-left text-[13px] transition-colors duration-fast focus-outline',
            shown
              ? 'bg-accent text-foreground'
              : 'text-muted-foreground is-hover:bg-accent/50',
          )}>
          <span className="min-w-0 truncate">{title}</span>
          {asks && !shown ? (
            <span
              role="img"
              aria-label="Needs you"
              data-slot="half-asks"
              className="size-[6px] shrink-0 rounded-full bg-attention"
            />
          ) : null}
        </button>
      ))}
    </nav>
  );
}

/**
 * Where a dragged chat is dropped to open beside the one on show: the right
 * half of the page. Lit only while the pointer is over it; the browser's page,
 * a view of its own over the window, steps aside meanwhile.
 */
export function SideDropZone({
  style,
  onEnter,
  onDropChat,
}: {
  /** The columns beside the list, whose right half it is; or the right half itself. */
  style: React.CSSProperties;
  onEnter: () => void;
  onDropChat: () => void;
}): React.JSX.Element {
  const [over, setOver] = useState(false);
  useReportOverlayOpen(true);
  return (
    <div
      data-slot="side-drop-zone"
      style={style}
      data-over={over ? '' : undefined}
      onDragEnter={() => {
        setOver(true);
        onEnter();
      }}
      onDragLeave={() => setOver(false)}
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
        event.dataTransfer.dropEffect = 'move';
        setOver(true);
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onDropChat();
      }}
      className="absolute inset-y-0 right-0 z-30 w-1/2 p-[8px]">
      <div
        className={cn(
          'pointer-events-none flex h-full items-center justify-center rounded-card border-2 border-dashed border-transparent',
          over && 'border-primary bg-primary/10',
        )}>
        {over ? (
          <span className="rounded-md border border-border bg-card px-[12px] py-[8px] text-[13px] font-medium text-foreground shadow-panel-md">
            {OPEN_TO_THE_SIDE}
          </span>
        ) : null}
      </div>
    </div>
  );
}

/** The border between the halves: dragged, or moved by the arrow keys, neither half under its least. */
export function HalvesDivider({
  left,
  room,
  onShare,
  style,
}: {
  left: number;
  /** Both halves together. */
  room: number;
  onShare: (share: number) => void;
  style?: React.CSSProperties;
}): React.JSX.Element {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  const resizeTo = useLatestCallback(
    (next: number): void => onShare(leftHalfOf(room, next / room) / room),
    [onShare],
  );
  const start = (event: React.MouseEvent): void => {
    event.preventDefault();
    const from = event.clientX;
    const move = ({ clientX }: MouseEvent): void =>
      resizeTo(left + clientX - from);
    const end = (): void => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', end);
      document.body.style.cursor = '';
      document.body.style.userSelect = '';
      stop.current = null;
    };
    stop.current = end;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', end);
  };
  return (
    <div
      data-slot="halves-divider"
      style={style}
      className="relative z-20 -ml-[3px] h-full w-[6px] justify-self-start">
      <PanelResizeHandle
        edge="right"
        label="Resize the two chats"
        onMouseDown={start}
        value={left}
        min={HALF_MIN_PX}
        max={room - HALF_MIN_PX}
        onResize={resizeTo}
        onReset={() => onShare(0.5)}
      />
    </div>
  );
}
