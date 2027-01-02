import { useContext, useEffect, useLayoutEffect, useState } from 'react';

import { holdOverlay } from '../../components/browser-occlusion';
import { createLiveValue, useLiveValue } from '../../components/live-value';
import {
  PanelResizeHandle,
  usePanelWidth,
} from '../../components/panel-resize';
import { Dialog } from '../../components/ui/dialog';
import { cn } from '../../components/ui/utils';
import { BROWSER_MIN_PX, LONE_CHAT_MIN_PX } from '../split-room';
import { ThreadUiMemoryContext, useThreadFlag } from '../thread-ui-memory';
import { BrowserPane } from './browser-pane';
import { BROWSER_PANE_OPEN_KEY } from './browser-pane-store';

/** Under this much room for the pane and the transcript together, the pane covers the transcript. */
const OVERLAY_BELOW_PX = 520;

/** What the transcript keeps when the pane sits beside it. */
const TRANSCRIPT_MIN_PX = LONE_CHAT_MIN_PX;

const WIDTH_KEY = 'chats.browserPaneWidth';
const DEFAULT_WIDTH = 440;
const MAX_WIDTH = 760;

/** The width the docked pane takes now, 0 while it is closed or lies over the transcript. */
const dockedWidth = createLiveValue(0);
/** The width the user gave it, whatever room there is for it. */
const chosenWidth = createLiveValue<number | null>(null);

/** The docked browser pane's real width, so the chat list gives way to it by its measured size. */
export function useDockedBrowserWidth(): number {
  return useLiveValue(dockedWidth);
}

/** The width the user gave the browser, which two open chats share the page with. */
export function useChosenBrowserWidth(): number {
  const stored = Number(localStorage.getItem(WIDTH_KEY)) || DEFAULT_WIDTH;
  return (
    useLiveValue(chosenWidth) ??
    Math.min(MAX_WIDTH, Math.max(BROWSER_MIN_PX, stored))
  );
}

/**
 * The chat grid's browser column, between the transcript and the agents panel.
 * Always a grid item on a wide window, zero wide while the pane is closed, so
 * the agents panel stays in its own track.
 */
export function BrowserColumn({
  narrow,
  chatTitle,
  page = null,
  reserve = TRANSCRIPT_MIN_PX,
}: {
  /** A phone-width window: no track, the pane covers the chat. */
  narrow: boolean;
  chatTitle: string;
  /** Beside two chats: the room they and the browser share, measured by the page (null until it is), and where the column stands. */
  page?: { area: number | null; place: React.CSSProperties } | null;
  /** What the chats beside it keep. */
  reserve?: number;
}): React.JSX.Element | null {
  const runId = useContext(ThreadUiMemoryContext);
  const [open, setOpen] = useThreadFlag(BROWSER_PANE_OPEN_KEY, false);
  const { width, minWidth, maxWidth, startResize, resizeTo } = usePanelWidth({
    storageKey: WIDTH_KEY,
    defaultWidth: DEFAULT_WIDTH,
    minWidth: BROWSER_MIN_PX,
    maxWidth: MAX_WIDTH,
    handleEdge: 'left',
  });
  const [column, setColumn] = useState<HTMLElement | null>(null);
  const [measured, setArea] = useState<number | null>(null);
  const area = page === null ? measured : page.area;
  const [fullScreen, setFullScreen] = useState(false);

  useEffect(() => {
    if (!open) {
      setFullScreen(false);
    }
  }, [open]);

  useLayoutEffect(() => {
    const transcript = column?.previousElementSibling;
    if (
      !open ||
      narrow ||
      page !== null ||
      !column ||
      !transcript ||
      typeof ResizeObserver === 'undefined'
    ) {
      setArea(null);
      return;
    }
    const measure = (): void =>
      setArea(transcript.clientWidth + column.offsetWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(transcript);
    observer.observe(column);
    return () => observer.disconnect();
  }, [column, open, narrow, page === null]);

  const overlay = open && area !== null && area < OVERLAY_BELOW_PX;
  const shown =
    area === null ? width : Math.min(width, Math.max(minWidth, area - reserve));
  const docked = open && !narrow && !overlay ? shown : 0;

  useLayoutEffect(() => {
    dockedWidth.set(docked);
  }, [docked]);
  useLayoutEffect(() => {
    chosenWidth.set(width);
  }, [width]);

  useLayoutEffect(
    () => () => {
      dockedWidth.set(0);
      chosenWidth.set(null);
    },
    [],
  );

  if (runId === null) {
    return null;
  }

  const pane = (
    <BrowserPane
      runId={runId}
      visible={open && !fullScreen}
      onClose={() => setOpen(false)}
      chatTitle={chatTitle}
      onFullScreen={setFullScreen}
    />
  );

  const fullScreenDialog = (
    <Dialog
      open={open && fullScreen}
      onClose={() => setFullScreen(false)}
      fullScreen
      coversBrowser={false}
      title={`Browser · ${chatTitle}`}>
      <div data-slot="browser-full-screen" className="h-full">
        <BrowserPane
          runId={runId}
          visible={open && fullScreen}
          onClose={() => setOpen(false)}
          chatTitle={chatTitle}
          fullScreen
          onFullScreen={setFullScreen}
        />
      </div>
    </Dialog>
  );

  if (narrow) {
    return open ? (
      <>
        <div
          data-slot="browser-column"
          className="absolute inset-0 z-20 bg-background">
          {pane}
        </div>
        {fullScreenDialog}
      </>
    ) : null;
  }

  const startPress = (event: React.MouseEvent): void => {
    const release = holdOverlay();
    window.addEventListener('mouseup', release, { once: true });
    startResize(event);
  };

  return (
    <aside
      ref={setColumn}
      data-slot="browser-column"
      aria-label="Browser"
      className={cn(
        'relative min-h-0',
        open && !overlay && 'border-l border-border pl-1.5',
      )}
      style={{ ...page?.place, width: open && !overlay ? shown : 0 }}>
      {open ? (
        overlay ? (
          <div
            data-slot="browser-overlay"
            className="absolute inset-y-0 right-0 z-20 border-l border-border bg-background shadow-panel-md"
            style={{ width: area ?? undefined }}>
            {pane}
          </div>
        ) : (
          <>
            <PanelResizeHandle
              edge="left"
              label="Resize browser"
              onMouseDown={startPress}
              value={shown}
              min={minWidth}
              max={maxWidth}
              onResize={resizeTo}
            />
            {pane}
          </>
        )
      ) : null}
      {fullScreenDialog}
    </aside>
  );
}
