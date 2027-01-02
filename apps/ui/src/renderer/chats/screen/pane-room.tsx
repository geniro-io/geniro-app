import { useEffect, useRef, useState } from 'react';

import { useDockedBrowserWidth } from '../browser/browser-column';
import { BROWSER_PANE_OPEN_KEY } from '../browser/browser-pane-store';
import { useThreadFlag, writeThreadFlag } from '../thread-ui-memory';
import { INSPECTOR_COLUMN_PX, THREAD_MIN_PX } from './chats-shared';

/**
 * Keeps the thread at least `THREAD_MIN_PX` wide: the chat list collapses
 * first, then the older of the inspector and the browser pane gives way to the
 * newer one, and a list shown again by hand and the inspector the same way. A
 * list folded only for room comes back once the window has room for it again.
 * A lone inspector always keeps its column; with no room left the thread gives
 * up width. Draws nothing.
 */
export function PaneRoom({
  runId,
  inspectorOpen,
  listWidth,
  listCollapsed,
  listPinned,
  listFoldedForRoom,
  onCollapseList,
  onRestoreList,
  onShutInspector,
  page = null,
}: {
  runId: string;
  inspectorOpen: boolean;
  listWidth: number;
  listCollapsed: boolean;
  listPinned: boolean;
  /** The list is folded by this component for room, not by the user or the tablet layout. */
  listFoldedForRoom: boolean;
  onCollapseList: () => void;
  onRestoreList: () => void;
  onShutInspector: () => void;
  /** The width of the page's columns, where the page measures them itself; null to measure the grid around it. */
  page?: number | null;
}): React.JSX.Element {
  const [browserOpen] = useThreadFlag(BROWSER_PANE_OPEN_KEY, false);
  const browser = useDockedBrowserWidth();
  const anchorRef = useRef<HTMLSpanElement>(null);
  const [measured, setWidth] = useState(0);
  const width = page ?? measured;
  const tickRef = useRef(0);
  const stampRef = useRef({ inspector: 0, browser: 0, list: 0 });
  useEffect(() => {
    const grid = anchorRef.current?.parentElement;
    if (
      grid === null ||
      grid === undefined ||
      page !== null ||
      typeof ResizeObserver === 'undefined'
    ) {
      return;
    }
    const observer = new ResizeObserver(() => setWidth(grid.clientWidth));
    setWidth(grid.clientWidth);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [page === null]);
  useEffect(() => {
    if (inspectorOpen) {
      tickRef.current += 1;
      stampRef.current.inspector = tickRef.current;
    }
  }, [inspectorOpen]);
  useEffect(() => {
    if (browserOpen) {
      tickRef.current += 1;
      stampRef.current.browser = tickRef.current;
    }
  }, [browserOpen]);
  useEffect(() => {
    if (listPinned) {
      tickRef.current += 1;
      stampRef.current.list = tickRef.current;
    }
  }, [listPinned]);
  useEffect(() => {
    if (width === 0) {
      return;
    }
    const list = listCollapsed ? 0 : listWidth;
    const columns =
      THREAD_MIN_PX + (inspectorOpen ? INSPECTOR_COLUMN_PX : 0) + browser;
    const needed = list + columns;
    if (listFoldedForRoom && width >= listWidth + columns) {
      onRestoreList();
      return;
    }
    if (width < needed && !listCollapsed && !listPinned) {
      onCollapseList();
      return;
    }
    if (width < needed && inspectorOpen && browserOpen) {
      if (stampRef.current.inspector < stampRef.current.browser) {
        onShutInspector();
      } else {
        writeThreadFlag(runId, BROWSER_PANE_OPEN_KEY, false);
      }
      return;
    }
    if (width < needed && inspectorOpen && !listCollapsed) {
      if (stampRef.current.inspector < stampRef.current.list) {
        onShutInspector();
      } else {
        onCollapseList();
      }
      return;
    }
  }, [
    width,
    runId,
    inspectorOpen,
    browserOpen,
    listWidth,
    listCollapsed,
    listPinned,
    listFoldedForRoom,
    onCollapseList,
    onRestoreList,
    onShutInspector,
    browser,
  ]);
  return <span ref={anchorRef} hidden />;
}
