import { useRef, useState } from 'react';

import type { DaemonHandle, DaemonMigration } from '../../shared/contracts';
import type { ChatCommand } from '../chats/Chats';
import { useHeldTabBar } from '../components/bottom-tab-bar';
import type { WayBack } from '../components/came-from';
import type { AppView } from '../components/nav-rail';
import { useLatestCallback } from '../components/use-latest-callback';
import { useNarrowViewport } from '../components/use-narrow-viewport';
import {
  useVisiblePage,
  useVisibleViewport,
} from '../components/use-visible-viewport';
import type { CatalogEntry } from '../settings/settings-catalog';
import type { AppPagesPart } from './use-app-pages';

/** The connection as the window sees it, and what stands over the pages. */
export function useWindowState({ appPages }: { appPages: AppPagesPart }) {
  const { initialRoute } = appPages;

  const [connected, setConnected] = useState(false);
  const [handle, setHandle] = useState<DaemonHandle | null>(null);
  /**
   * Why the daemon is not answering, in its own words. Held even while a retry
   * is in flight — clearing it on every attempt would blank the one sentence
   * explaining the failure several times a second, since Socket.IO retries on
   * its own schedule.
   */
  const [connectionError, setConnectionError] = useState<string | null>(null);
  /**
   * Why the daemon could not be STARTED — the supervisor's own reason, while
   * no handle has ever arrived. Kept apart from `connectionError`: a start
   * still in flight is not a failure and the startup screen says so, while a
   * socket that dropped after the daemon answered is the banner's business.
   */
  const [startError, setStartError] = useState<string | null>(null);
  /** When the shell began waiting for a daemon — the startup screen's clock. */
  const [waitingSince, setWaitingSince] = useState(() => Date.now());
  /** The data migration a starting daemon is running, as the supervisor reports it. */
  const [migrating, setMigrating] = useState<DaemonMigration | null>(null);
  const handleRef = useRef<DaemonHandle | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const [debugOpen, setDebugOpen] = useState(false);
  /**
   * Whether the user has pressed the rail's update control this launch.
   *
   * The only thing that turns a failed install into something the status row
   * reports: a background CHECK that could not reach GitHub is not a fault
   * they asked about. There is no longer a DISMISSED version beside it — the
   * offer lives in the status row now, at the size of the row, so there is
   * nothing to wave away and nothing interrupting a view to be waved away from.
   */
  const [updateEngaged, setUpdateEngaged] = useState(false);
  const narrowViewport = useNarrowViewport();
  const heldTabBar = useHeldTabBar();
  useVisibleViewport();
  const visiblePage = useVisiblePage(heldTabBar);
  /** Bumped to open the chat search: the title bar's field and ⌘K. */
  const [chatSearchSignal, setChatSearchSignal] = useState(0);
  const [chatCommand, setChatCommand] = useState<ChatCommand | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  /**
   * Bumped when a view's own tab is pressed while it is on show, or a link asks
   * for its first page: the phone's way back to the chat list, for one.
   */
  const [homeSignals, setHomeSignals] = useState<
    Partial<Record<AppView, number>>
  >({});
  const showFirstPage = useLatestCallback(
    (of: AppView): void =>
      setHomeSignals((signals) => ({
        ...signals,
        [of]: (signals[of] ?? 0) + 1,
      })),
    [],
  );
  /**
   * Whether Settings shows a SECTION rather than its list of sections, on a
   * phone. Here rather than inside Settings for `settingsSection`'s reason:
   * Settings is unmounted while hidden, and a jump from another screen
   * ("Manage fast actions") must land in the section, not on the list.
   */
  const [settingsSectionOpen, setSettingsSectionOpen] = useState(
    () => initialRoute?.view === 'settings' && initialRoute.section !== null,
  );
  const [settingOpensAt, setSettingOpensAt] = useState<CatalogEntry | null>(
    null,
  );
  const [memoryFocus, setMemoryFocus] = useState<string | null>(null);
  const [memoryConflictsRequest, setMemoryConflictsRequest] = useState(false);
  const settingsWayBackRef = useRef<WayBack | null>(null);

  return {
    narrowViewport,
    settingsSectionOpen,
    setSettingsSectionOpen,
    settingsWayBackRef,
    handle,
    connected,
    setConnectionError,
    handleRef,
    setStartError,
    setMigrating,
    setConnected,
    setHandle,
    setReconnecting,
    connectionError,
    startError,
    reconnecting,
    setDebugOpen,
    setChatSearchSignal,
    setChatCommand,
    setShortcutsOpen,
    setMemoryConflictsRequest,
    setMemoryFocus,
    setSettingOpensAt,
    showFirstPage,
    updateEngaged,
    setUpdateEngaged,
    homeSignals,
    chatSearchSignal,
    chatCommand,
    memoryFocus,
    settingOpensAt,
    memoryConflictsRequest,
    shortcutsOpen,
    waitingSince,
    migrating,
    setWaitingSince,
    visiblePage,
    debugOpen,
    heldTabBar,
  };
}

export type WindowStatePart = ReturnType<typeof useWindowState>;
