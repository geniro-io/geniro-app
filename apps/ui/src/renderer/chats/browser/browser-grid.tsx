import { TriangleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';

import { isLoopbackAddress } from '../../../shared/loopback-address';
import { useNotice } from '../../components/action-notice';
import { useLatestCallback } from '../../components/use-latest-callback';
import { describeDaemonError } from '../../daemon-api';
import {
  readThreadFlag,
  useThreadFlag,
  writeThreadFlag,
} from '../thread-ui-memory';
import { BrowserPaneContext } from './browser-pane-context';
import { BROWSER_PANE_OPEN_KEY } from './browser-pane-store';

/**
 * The chat screen's grid, with the open chat's browser offered to everything in
 * it (the transcript's links first of all).
 *
 * Its own component so the pane's open state and the agent-tab events stay off
 * Chats' render path: this re-renders on them, its `children` do not.
 */
export function BrowserGrid({
  runId,
  offered = runId !== null,
  isElsewhere = false,
  shown = true,
  onShowHalf,
  gridRef,
  className,
  style,
  children,
}: {
  /** The open chat, or null where no browser is offered (no run, a paired device, a hosted screen). */
  runId: string | null;
  offered?: boolean;
  /** The chat works on another machine, so a `localhost` it names is there. */
  isElsewhere?: boolean;
  /** This chat's browser is the one beside the page; a tab its agent opens in the other half waits for its turn. */
  shown?: boolean;
  /** Make the half this chat stands in the active one. */
  onShowHalf?: () => void;
  gridRef?: (grid: HTMLDivElement | null) => void;
  className?: string;
  style?: React.CSSProperties;
  children: React.ReactNode;
}): React.JSX.Element {
  const [open, setOpen] = useThreadFlag(BROWSER_PANE_OPEN_KEY, false);
  const notice = useNotice();
  const openRef = useRef(open);
  openRef.current = open;
  const runIdRef = useRef<string | null>(runId);
  runIdRef.current = runId;

  const shownRef = useRef(shown);
  shownRef.current = shown;
  const showHalf = useLatestCallback((): void => onShowHalf?.(), []);

  const enabled = runId !== null;

  useEffect(() => {
    if (!offered) {
      return;
    }
    const openColumn = (id: string): void => {
      if (readThreadFlag(id, BROWSER_PANE_OPEN_KEY) !== true) {
        writeThreadFlag(id, BROWSER_PANE_OPEN_KEY, true);
      }
    };
    return window.geniro.onBrowserState((event) => {
      const id = event.state.runId;
      const here = id === runIdRef.current;
      if (event.dockedBack && here) {
        showHalf();
      }
      if (
        event.dockedBack ||
        (event.agentOpenedTabId !== null && here && shownRef.current)
      ) {
        openColumn(id);
      }
    });
  }, [offered, showHalf]);

  // A stable setter, so the controls below change only with the run: the flag's
  // own setter changes identity on every toggle, and every row that reads the
  // pane would re-render with it.
  const showPane = useLatestCallback((value: boolean): void => {
    setOpen(value);
  }, []);
  const openPane = useLatestCallback(
    (tabId: string | null): void => {
      if (runId === null) {
        return;
      }
      if (tabId !== null) {
        void window.geniro.browserSelectTab(runId, tabId);
      }
      showPane(true);
    },
    [runId, showPane],
  );
  const isOnlyHere = useLatestCallback(
    (url: string): boolean => isElsewhere && isLoopbackAddress(url),
    [isElsewhere],
  );
  const openUrl = useLatestCallback(
    (url: string): void => {
      if (runId === null) {
        return;
      }
      void window.geniro.browserOpenTab(runId, url).then(
        () => {
          showPane(true);
        },
        (error: unknown) => {
          if (isOnlyHere(url)) {
            notice.show({
              id: 'server-page-not-opened',
              icon: <TriangleAlert />,
              title: `${new URL(url).host} was not opened`,
              detail: describeDaemonError(error),
            });
            return;
          }
          window.open(url, '_blank', 'noopener');
        },
      );
    },
    [runId, showPane, isOnlyHere, notice],
  );
  const isOpen = useLatestCallback((): boolean => openRef.current, []);
  const controls = useMemo(
    () => ({ openPane, openUrl, isOpen, isOnlyHere }),
    [openPane, openUrl, isOpen, isOnlyHere],
  );

  return (
    <BrowserPaneContext.Provider value={enabled ? controls : null}>
      <div ref={gridRef} className={className} style={style}>
        {children}
      </div>
    </BrowserPaneContext.Provider>
  );
}
