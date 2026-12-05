import { Search } from 'lucide-react';

import { TITLEBAR_CONTENT_INSET } from '../../shared/contracts';
import { primaryKeys } from '../../shared/shortcuts';
import type { FooterUpdate } from '../updates/update-status';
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
 * The desktop window's title bar: one 38px band on the window surface above
 * every column, and the window's only drag region. A browser draws none.
 *
 * The chat search field is centred on the WINDOW, positioned absolutely: a
 * flex centre would drift each time a control on the right came or went. The
 * update control stands first in the right cluster, so its changing width
 * never moves the glyphs after it.
 */
export function TitleBar({
  onOpenSearch,
  update,
  onInstallUpdate,
  onRelaunchUpdate,
  onShowUpdateDetails,
  usage,
  background,
  waiting,
  practice,
}: {
  /** Opens the chat search; absent draws no field (no daemon yet). */
  onOpenSearch?: () => void;
  update: FooterUpdate;
  onInstallUpdate?: () => void;
  onRelaunchUpdate?: () => void;
  onShowUpdateDetails?: () => void;
  /** The app-wide usage control (`AppUsageButton`), handed in already wired. */
  usage?: React.ReactNode;
  /** The app's background work (`BackgroundJobsButton`), handed in already wired. */
  background?: React.ReactNode;
  /** What is waiting on the user (`WaitingStatus`), handed in already wired. */
  waiting?: React.ReactNode;
  /** The way back to a hidden practice (`PracticeTitleChip`), handed in already wired. */
  practice?: React.ReactNode;
}): React.JSX.Element {
  return (
    <header
      data-slot="titlebar"
      // No `gap` on this row: the field is positioned on the window, and the
      // cluster carries its own spacing.
      className="app-drag relative flex h-titlebar shrink-0 items-center bg-window pr-[14px]"
      style={{ paddingLeft: TITLEBAR_CONTENT_INSET }}>
      {onOpenSearch === undefined ? null : (
        <button
          type="button"
          data-slot="titlebar-search"
          onClick={onOpenSearch}
          aria-keyshortcuts="Meta+K"
          title={`Search chats (${CHAT_SEARCH_KEYS})`}
          className="app-no-drag absolute left-1/2 flex h-[24px] w-[380px] max-w-[40%] -translate-x-1/2 items-center gap-[8px] rounded-md bg-card pr-[6px] pl-[9px] text-[12px] text-hint transition-colors duration-fast ease-standard hover:text-muted-foreground focus-outline">
          <Search aria-hidden="true" className="size-[14px] shrink-0" />
          <span className="min-w-0 flex-1 truncate text-left">
            Search chats…
          </span>
          <Kbd aria-hidden="true">{CHAT_SEARCH_KEYS}</Kbd>
        </button>
      )}

      <div className="ml-auto flex shrink-0 items-center gap-[14px]">
        <UpdateControl
          update={update}
          onInstall={onInstallUpdate}
          onRelaunch={onRelaunchUpdate}
          onShowDetails={onShowUpdateDetails}
        />
        {practice}
        {waiting}
        {background}
        {usage}
      </div>
    </header>
  );
}
