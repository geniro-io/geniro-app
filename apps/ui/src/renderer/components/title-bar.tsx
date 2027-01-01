import { Search } from 'lucide-react';

import { MENU_WIDTH } from '../../shared/contracts';
import { primaryKeys } from '../../shared/shortcuts';
import type { FooterUpdate } from '../updates/update-status';
import { Logo } from './logo';
import { Kbd } from './ui/kbd';
import { UpdateControl } from './update-control';

export const CHAT_SEARCH_KEYS = primaryKeys('chat-search');

/**
 * The look every pressable control in the bar shares: out of the drag region,
 * quiet until hovered, outlined on keyboard focus. Callers add their own size.
 */
export const TITLE_BAR_CONTROL =
  'app-no-drag rounded-md text-muted-foreground transition-colors duration-fast ease-standard hover:bg-accent hover:text-foreground focus-outline';

/**
 * The bar's tracks: the window buttons, the logo and the menu's button over the menu, the search field
 * (at most 380px and 40% of the bar) and the right cluster. The outer two share
 * what the field leaves, so it stands on the window's centre until the cluster
 * needs more than its share, and then moves aside instead of running under it.
 */
const TITLEBAR_COLUMNS = `minmax(${MENU_WIDTH}px,1fr) minmax(0,min(380px,40%)) minmax(max-content,1fr)`;

/**
 * The desktop window's title bar: one 38px band on the window surface above
 * every column, and the window's only drag region. A browser draws none.
 *
 * The chat search field is centred on the WINDOW by its track, not by its own
 * position: a flex centre would drift each time a control on the right came or
 * went, and a position taken from the window would run under that cluster when
 * the window narrows. The update control stands first in the right cluster, so
 * its changing width never moves the glyphs after it.
 */
export function TitleBar({
  menu,
  onOpenSearch,
  update,
  countWorking,
  onInstallUpdate,
  onRelaunchUpdate,
  onShowUpdateDetails,
  activity,
  waiting,
  practice,
}: {
  /** Folds the main menu and brings it back (`MenuToggle`), handed in already wired. */
  menu?: React.ReactNode;
  /** Opens the chat search; absent draws no field (no daemon yet). */
  onOpenSearch?: () => void;
  update: FooterUpdate;
  /** How many threads a restart would cut off, asked when its card opens. */
  countWorking?: () => Promise<number | null>;
  onInstallUpdate?: () => void;
  onRelaunchUpdate?: () => void;
  onShowUpdateDetails?: () => void;
  /** What the app is doing (`ActivityButton`), handed in already wired. */
  activity?: React.ReactNode;
  /** What is waiting on the user (`WaitingStatus`), handed in already wired. */
  waiting?: React.ReactNode;
  /** The way back to a hidden practice (`PracticeTitleChip`), handed in already wired. */
  practice?: React.ReactNode;
}): React.JSX.Element {
  return (
    <header
      data-slot="titlebar"
      // No `gap` on this row: it would move the tracks the field is centred
      // by, and the cluster carries its own spacing.
      className="app-drag relative grid h-titlebar shrink-0 items-center bg-window"
      style={{ gridTemplateColumns: TITLEBAR_COLUMNS }}>
      {/* The window buttons stand before the logo; full screen takes them away. */}
      <div
        data-slot="brand"
        className="col-start-1 row-start-1 flex h-full items-center justify-between pr-[7px] pl-[max(var(--window-controls-inset,0px),10px)]"
        style={{ width: MENU_WIDTH }}>
        <Logo size="bar" />
        {menu}
      </div>
      {onOpenSearch === undefined ? null : (
        <button
          type="button"
          data-slot="titlebar-search"
          onClick={onOpenSearch}
          aria-keyshortcuts="Meta+K"
          title={`Search chats (${CHAT_SEARCH_KEYS})`}
          className="app-no-drag col-start-2 row-start-1 flex h-[24px] min-w-0 items-center gap-[8px] rounded-md bg-card pr-[6px] pl-[9px] text-[12px] text-hint transition-colors duration-fast ease-standard hover:text-muted-foreground focus-outline">
          <Search aria-hidden="true" className="size-[14px] shrink-0" />
          <span className="min-w-0 flex-1 truncate text-left">
            Search chats…
          </span>
          <Kbd aria-hidden="true">{CHAT_SEARCH_KEYS}</Kbd>
        </button>
      )}

      <div
        data-slot="titlebar-cluster"
        className="col-start-3 row-start-1 flex shrink-0 items-center justify-self-end gap-[14px] pr-[14px] pl-[12px]">
        <UpdateControl
          update={update}
          countWorking={countWorking}
          onInstall={onInstallUpdate}
          onRelaunch={onRelaunchUpdate}
          onShowDetails={onShowUpdateDetails}
        />
        {practice}
        {waiting}
        {activity}
      </div>
    </header>
  );
}
