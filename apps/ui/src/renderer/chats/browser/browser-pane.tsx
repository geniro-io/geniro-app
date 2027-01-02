import {
  ArrowLeft,
  ArrowRight,
  MoreHorizontal,
  PictureInPicture2,
  Plus,
  RotateCw,
  Square,
  SquareMousePointer,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  BROWSER_PAGE_WIDTHS,
  BROWSER_TAB_NAME_MAX,
  type BrowserFindQuery,
  type BrowserPageWidth,
  type BrowserRunState,
  type BrowserTabAction,
  type BrowserTabLabel,
  type BrowserTabState,
  PHONE_PAGE_WIDTH,
} from '../../../shared/contracts';
import { matchesShortcut, primaryKeys } from '../../../shared/shortcuts';
import { anyOverlayOpen } from '../../components/browser-occlusion';
import { ColorRenameMenu } from '../../components/color-rename-menu';
import { ConfirmDialog } from '../../components/confirm-dialog';
import { EmptyState } from '../../components/empty-state';
import { ErrorBanner } from '../../components/error-banner';
import { InlineRenameInput } from '../../components/inline-rename-input';
import { ipcErrorText } from '../../components/ipc-error-text';
import {
  tabId as tabButtonId,
  tabPanelId,
  TabStrip,
} from '../../components/tab-strip';
import { Button } from '../../components/ui/button';
import { Menu, type MenuGroup } from '../../components/ui/menu';
import { PALETTE_DOT_CLASS } from '../../components/ui/palette';
import { Tag } from '../../components/ui/tag';
import { cn } from '../../components/ui/utils';
import { useGlobalChord } from '../../components/use-global-chord';
import { useLatestCallback } from '../../components/use-latest-callback';
import { BrowserAddressField } from './browser-address-field';
import { BrowserFindBar } from './browser-find-bar';
import { BrowserNewTabPage } from './browser-new-tab-page';
import { BrowserAuthPrompt, BrowserLoadFailed } from './browser-tab-notice';
import { isPasskeyChallengeUrl } from './passkey-challenge';
import { BrowserPasskeyHint, passkeyHintKey } from './passkey-hint';
import { useBrowserState } from './use-browser-state';
import { useBrowserView } from './use-browser-view';
import { usePaneInUse } from './use-pane-in-use';

/** Below this width the toolbar keeps back and the address; Forward and Reload move into the menu. */
const COMPACT_WIDTH_PX = 380;

const TAB_LABEL_MAX = 22;

/** How long the bar says that a picture went to the message, where the message field is out of sight. */
const ADDED_SHOWN_MS = 2500;

const PAGE_WIDTH_LABEL: Record<BrowserPageWidth, string> = {
  390: 'Phone · 390',
  1280: 'Desktop · 1280',
};

const PANE_WIDTH = 'width:pane';
const widthValue = (width: BrowserPageWidth): string => `width:${width}`;

function hostOf(address: string): string {
  try {
    return new URL(address).host;
  } catch {
    return address;
  }
}

function pageLabel(tab: BrowserTabState): string {
  const text = tab.title !== '' ? tab.title : hostOf(tab.url);
  return text === '' ? 'New tab' : text;
}

function tabLabel(tab: BrowserTabState): string {
  const label = tab.name ?? pageLabel(tab);
  return label.length > TAB_LABEL_MAX
    ? `${label.slice(0, TAB_LABEL_MAX - 1)}…`
    : label;
}

function tabTitle(tab: BrowserTabState): string {
  const opened = tab.openedBy === null ? '' : `Opened by ${tab.openedBy} · `;
  const named =
    tab.name === null ? pageLabel(tab) : `${tab.name} · ${pageLabel(tab)}`;
  return `${opened}${named} — double-click to rename`;
}

function isBlank(tab: BrowserTabState): boolean {
  return tab.url === '' || tab.url === 'about:blank';
}

/** Everything the toolbar has no room for: the tab, the window it stands in and the page itself. */
function browserMenuGroups({
  tab,
  poppedOut,
  fullScreen,
  compact,
  stripShown,
  pageShown,
}: {
  tab: BrowserTabState | null;
  poppedOut: boolean;
  /** Null where the host offers no full-screen view. */
  fullScreen: boolean | null;
  /** The toolbar is too narrow for Forward and Reload. */
  compact: boolean;
  stripShown: boolean;
  /** A page stands here to be pictured and searched, not a failure or a sign-in. */
  pageShown: boolean;
}): MenuGroup[] {
  const noTab = tab === null;
  const noPage = noTab || isBlank(tab);
  return [
    {
      note:
        stripShown || noTab || tab.openedBy === null
          ? undefined
          : `Opened by ${tab.openedBy}`,
      items: [
        ...(compact
          ? [
              {
                value: 'forward',
                label: 'Forward',
                disabled: noTab || !tab.canGoForward,
              },
              {
                value: 'reload',
                label: tab?.loading ? 'Stop loading' : 'Reload',
                disabled: noTab,
              },
            ]
          : []),
        { value: 'newTab', label: 'New tab' },
        ...(stripShown || noTab
          ? []
          : [{ value: 'rename', label: 'Rename tab…' }]),
        { value: 'close', label: 'Close tab', disabled: noTab },
      ],
    },
    {
      items: [
        {
          value: 'shot',
          label: 'Add screenshot to message',
          disabled: !pageShown,
        },
        {
          value: 'find',
          label: 'Find on page',
          shortcut: primaryKeys('find-in-thread'),
          disabled: !pageShown,
        },
      ],
    },
    {
      label: 'Page width',
      items: [
        {
          value: PANE_WIDTH,
          label: 'Pane width',
          checked: !noTab && tab.pageWidth === null,
          disabled: noTab,
        },
        ...BROWSER_PAGE_WIDTHS.map((width) => ({
          value: widthValue(width),
          label: PAGE_WIDTH_LABEL[width],
          checked: tab?.pageWidth === width,
          disabled: noTab,
        })),
      ],
    },
    {
      items: [
        {
          value: poppedOut ? 'dock' : 'popOut',
          label: poppedOut ? 'Dock back' : 'Open in new window',
        },
        ...(fullScreen === null
          ? []
          : [
              {
                value: fullScreen ? 'exitFullScreen' : 'fullScreen',
                label: fullScreen ? 'Exit full screen' : 'Open full screen',
                disabled: poppedOut && !fullScreen,
              },
            ]),
        {
          value: 'openExternal',
          label: 'Open in system browser',
          disabled: noPage,
        },
      ],
    },
    {
      items: [
        { value: 'copyUrl', label: 'Copy address', disabled: noPage },
        { value: 'devtools', label: 'Open DevTools', disabled: noTab },
        { value: 'clearCookies', label: 'Clear cookies…', disabled: noTab },
      ],
    },
  ];
}

const TAB_ACTIONS: readonly BrowserTabAction[] = [
  'devtools',
  'openExternal',
  'copyUrl',
];

function isTabAction(value: string): value is BrowserTabAction {
  return (TAB_ACTIONS as readonly string[]).includes(value);
}

const EMPTY_RUN = (runId: string): BrowserRunState => ({
  runId,
  tabs: [],
  activeTabId: null,
  poppedOut: false,
  recent: [],
});

/**
 * One chat's in-app browser: the address bar and the page itself, which is a
 * native view main places over this pane's placeholder, with a row of tabs
 * from the second one on. Anything the pane must
 * draw over the page (a failure, a sign-in, the start page) hides the view.
 */
export function BrowserPane({
  runId,
  visible,
  onClose,
  chatTitle = 'Chat',
  fullScreen = false,
  onFullScreen,
  windowed = false,
}: {
  runId: string;
  visible: boolean;
  /** Absent, the pane has no close button. */
  onClose?: () => void;
  chatTitle?: string;
  /** Drawn inside the full-screen dialog, whose ✕ takes the pane's place. */
  fullScreen?: boolean;
  /** Absent, the expand menu offers no full-screen view. */
  onFullScreen?: (on: boolean) => void;
  /** Drawn in the chat's own browser window, which holds the page while popped out. */
  windowed?: boolean;
}): React.JSX.Element | null {
  const read = useBrowserState(runId);
  const state = read ?? EMPTY_RUN(runId);
  const tabs = state.tabs;
  const active =
    tabs.find((tab) => tab.id === state.activeTabId) ?? tabs[0] ?? null;
  const [menuOpen, setMenuOpen] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [passkeyDismissed, setPasskeyDismissed] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  useEffect(() => setRenaming(null), [runId]);
  const [compact, setCompact] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const placeholderRef = useRef<HTMLDivElement | null>(null);
  const menuTriggerRef = useRef<HTMLButtonElement | null>(null);

  const startPage = active === null || (isBlank(active) && !active.error);
  const noticeShown =
    active !== null && (active.error !== null || active.authRequest !== null);
  const wantsView =
    visible &&
    read !== null &&
    (windowed || !state.poppedOut) &&
    !startPage &&
    !noticeShown;
  const pageWidth = active?.pageWidth ?? null;
  const { still } = useBrowserView(runId, placeholderRef, wantsView, pageWidth);
  usePaneInUse(runId, rootRef, visible);

  const shown = visible && (windowed || !state.poppedOut);
  /** The tab whose page is on show here, the only one that can be searched or picked from. */
  const pageTabId = shown && !startPage && !noticeShown ? active.id : null;
  /** The tab picking goes on in, through an error an agent's navigation met as well: the page may be back under the next click. */
  const pickTabId = shown && !startPage ? active.id : null;
  const [findingIn, setFindingIn] = useState<string | null>(null);
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const [clearing, setClearing] = useState<{
    tab: BrowserTabState;
    busy: boolean;
    error: string | null;
  } | null>(null);
  const [added, setAdded] = useState(false);
  useEffect(() => {
    if (!added) {
      return;
    }
    const timer = setTimeout(() => setAdded(false), ADDED_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [added]);

  useEffect(() => {
    const element = rootRef.current;
    if (element === null || typeof ResizeObserver === 'undefined') {
      return;
    }
    const observer = new ResizeObserver(() =>
      setCompact(
        element.clientWidth > 0 && element.clientWidth < COMPACT_WIDTH_PX,
      ),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [visible]);

  const attempt = useLatestCallback((work: Promise<unknown>): void => {
    work.then(
      () => setFailure(null),
      (error: unknown) => setFailure(ipcErrorText(error)),
    );
  }, []);

  const picking = active !== null && active.picked !== null;
  const pick = useLatestCallback((on: boolean): void => {
    const tabId = on ? pageTabId : pickTabId;
    if (tabId !== null) {
      attempt(window.geniro.browserPick(runId, tabId, on));
    }
  }, []);
  // Nothing says that clicks still pick once the page is out of sight, so picking ends with it.
  useEffect(
    () =>
      pickTabId === null
        ? undefined
        : () => {
            window.geniro
              .browserPick(runId, pickTabId, false)
              .catch(() => undefined);
          },
    [runId, pickTabId],
  );
  useEffect(() => {
    if (!picking || pickTabId === null) {
      return;
    }
    // Ahead of everything else Escape does here: it would stop the agent's turn from the message field.
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && !anyOverlayOpen()) {
        event.preventDefault();
        event.stopPropagation();
        pick(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [picking, pickTabId, pick]);
  const isPickChord = useLatestCallback(
    (event: KeyboardEvent): boolean =>
      (picking ? pickTabId : pageTabId) !== null &&
      matchesShortcut(event, 'pick-element'),
    [],
  );
  const togglePick = useLatestCallback((): void => pick(!picking), []);
  useGlobalChord(isPickChord, togglePick);

  const openFind = useLatestCallback((): void => {
    if (pageTabId === null) {
      return;
    }
    setFindingIn(pageTabId);
    findInputRef.current?.select();
    findInputRef.current?.focus();
  }, []);
  const find = useLatestCallback(
    (query: BrowserFindQuery | null): void => {
      if (pageTabId === null) {
        return;
      }
      const asked = window.geniro.browserFind(runId, pageTabId, query);
      if (query === null) {
        asked.catch(() => undefined);
      } else {
        attempt(asked);
      }
    },
    [runId, pageTabId],
  );
  const closeFind = (): void => {
    setFindingIn(null);
    window.geniro.browserFocus(runId).catch(() => undefined);
  };
  useEffect(
    () =>
      shown
        ? window.geniro.onBrowserState((event) => {
            if (event.state.runId !== runId) {
              return;
            }
            if (event.findRequested === true) {
              openFind();
            }
            if (event.problem !== undefined) {
              setFailure(event.problem);
            }
          })
        : undefined,
    [runId, shown, openFind],
  );

  const addScreenshot = async (tabId: string): Promise<void> => {
    await window.geniro.browserShotToMessage(runId, tabId);
    setAdded(windowed || fullScreen);
  };
  const clearCookies = async (tab: BrowserTabState): Promise<void> => {
    setClearing({ tab, busy: true, error: null });
    try {
      await window.geniro.browserTabAction(runId, tab.id, 'clearCookies');
      setClearing(null);
    } catch (error) {
      setClearing({
        tab,
        busy: false,
        error: ipcErrorText(error),
      });
    }
  };

  const openAddress = useLatestCallback(
    (input: string, typedOver: string | null = active?.id ?? null): void => {
      const target = tabs.find((tab) => tab.id === typedOver) ?? active;
      const open = async (): Promise<void> => {
        const tabId =
          target?.id ?? (await window.geniro.browserOpenTab(runId, null));
        if (target !== active) {
          await window.geniro.browserSelectTab(runId, tabId);
        }
        await window.geniro.browserNavigate(runId, tabId, input);
        await window.geniro.browserFocus(runId);
      };
      attempt(open());
    },
    [runId, active, tabs],
  );

  const history = (action: 'back' | 'forward' | 'reload' | 'stop'): void => {
    if (active !== null) {
      attempt(window.geniro.browserHistory(runId, active.id, action));
    }
  };

  const onMenuSelect = useLatestCallback(
    (value: string): void => {
      setMenuOpen(false);
      switch (value) {
        case 'newTab':
          attempt(window.geniro.browserOpenTab(runId, null));
          return;
        case 'popOut':
          onFullScreen?.(false);
          attempt(window.geniro.browserPopOut(runId, chatTitle));
          return;
        case 'dock':
          attempt(window.geniro.browserDock(runId));
          return;
        case 'fullScreen':
          onFullScreen?.(true);
          return;
        case 'exitFullScreen':
          onFullScreen?.(false);
          return;
      }
      if (active === null) {
        return;
      }
      if (value === 'close') {
        attempt(window.geniro.browserCloseTab(runId, active.id));
      } else if (value === 'shot') {
        attempt(addScreenshot(active.id));
      } else if (value === 'find') {
        openFind();
      } else if (value.startsWith('width:')) {
        attempt(
          window.geniro.browserSetPageWidth(
            runId,
            active.id,
            BROWSER_PAGE_WIDTHS.find((width) => widthValue(width) === value) ??
              null,
          ),
        );
      } else if (value === 'clearCookies') {
        setClearing({ tab: active, busy: false, error: null });
      } else if (value === 'rename') {
        setRenaming(active.id);
      } else if (value === 'forward') {
        history('forward');
      } else if (value === 'reload') {
        history(active.loading ? 'stop' : 'reload');
      } else if (isTabAction(value)) {
        attempt(window.geniro.browserTabAction(runId, active.id, value));
      }
    },
    [runId, active, chatTitle, onFullScreen],
  );

  if (!visible) {
    return null;
  }

  const labelTab = (tabId: string, label: BrowserTabLabel): void => {
    attempt(window.geniro.browserLabelTab(runId, tabId, label));
  };

  const stripShown = tabs.length > 1 || renaming !== null;
  const header = stripShown ? (
    <div className="flex h-[38px] shrink-0 items-center gap-[4px] pr-[6px] pl-[8px]">
      <TabStrip
        className="min-w-0 flex-1 border-b-0 pb-0 [&_[data-slot=tab-pill]]:h-[26px] [&_[role=tab]]:text-[12px]"
        label="Browser tabs"
        idPrefix={`browser-${runId}`}
        tabs={tabs.map((tab) => ({
          id: tab.id,
          label: tabLabel(tab),
          title: tabTitle(tab),
          leading: (
            <ColorRenameMenu
              color={tab.color}
              onRecolor={(color) => labelTab(tab.id, { color })}
              onRename={() => setRenaming(tab.id)}
              ariaLabel={`Options for tab ${tabLabel(tab)}`}
              emptyIcon={
                <span
                  aria-hidden="true"
                  className="block size-[8px] shrink-0 rounded-full bg-hint"
                />
              }
              side="bottom"
              triggerSlot="browser-tab-color"
              focusable={false}
            />
          ),
          ...(renaming === tab.id
            ? {
                editor: (
                  <InlineRenameInput
                    value={tab.name ?? pageLabel(tab)}
                    maxLength={BROWSER_TAB_NAME_MAX}
                    ariaLabel={`Rename tab ${tabLabel(tab)}`}
                    className="w-36"
                    returnFocus={() =>
                      tabs.length > 1
                        ? document.getElementById(
                            tabButtonId(`browser-${runId}`, tab.id),
                          )
                        : menuTriggerRef.current
                    }
                    onCommit={(name) => {
                      setRenaming(null);
                      labelTab(tab.id, {
                        name: name.trim().slice(0, BROWSER_TAB_NAME_MAX),
                      });
                    }}
                    onCancel={() => setRenaming(null)}
                  />
                ),
              }
            : {}),
        }))}
        value={active?.id ?? ''}
        onSelect={(tabId) =>
          attempt(window.geniro.browserSelectTab(runId, tabId))
        }
        onDoubleClick={setRenaming}
        onClose={(tabId) =>
          attempt(window.geniro.browserCloseTab(runId, tabId))
        }
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="text-muted-foreground"
        aria-label="New tab"
        title="New tab"
        onClick={() => attempt(window.geniro.browserOpenTab(runId, null))}>
        <Plus />
      </Button>
    </div>
  ) : null;

  const drivingBanner =
    active === null || active.drivenBy === null ? null : (
      <div
        data-slot="browser-driving-banner"
        role="status"
        title={`${active.drivenBy} is reading this tab`}
        className="flex h-[22px] min-w-0 shrink items-center gap-[5px] whitespace-nowrap text-[12px] text-hint">
        <span
          aria-hidden="true"
          className={cn(
            'flex size-[14px] shrink-0 items-center justify-center rounded-full text-[9px] font-semibold text-background',
            active.color === null
              ? 'bg-muted-foreground'
              : PALETTE_DOT_CLASS[active.color],
          )}>
          {active.drivenBy.charAt(0).toUpperCase()}
        </span>
        {/* Beside what picking says the bar has no room for a name; the tooltip says it. */}
        <span className={picking ? 'sr-only' : 'min-w-0 truncate'}>
          {active.drivenBy} is reading
        </span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="shrink-0"
          onClick={() =>
            attempt(window.geniro.browserStopAgent(runId, active.id))
          }>
          Stop
        </Button>
      </div>
    );

  const widthChip =
    active === null || active.pageWidth === null ? null : (
      <button
        type="button"
        data-slot="browser-width-chip"
        aria-label={`Page held at ${active.pageWidth} px. Follow the pane again`}
        title="Follow the pane again"
        className="flex h-[20px] shrink-0 cursor-pointer items-center gap-[4px] rounded-pill bg-info-soft pr-[6px] pl-[8px] text-[12px] whitespace-nowrap text-foreground focus-outline"
        onClick={() =>
          attempt(window.geniro.browserSetPageWidth(runId, active.id, null))
        }>
        {active.pageWidth} px
        <X aria-hidden="true" className="size-[10px]" />
      </button>
    );

  /** What the bar says in the address's place while clicks pick, or just after a picture went out of sight. */
  const barNote = picking
    ? active.picked === 0
      ? 'Click an element'
      : `Added as ${active.picked}`
    : added
      ? 'Screenshot added'
      : null;

  const pageMenu = (
    <span className="relative inline-flex">
      <Button
        ref={menuTriggerRef}
        type="button"
        variant="ghost"
        size="icon"
        data-menu-trigger
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        className="text-muted-foreground"
        aria-label="More in the browser"
        title="More in the browser"
        onClick={() => setMenuOpen((wasOpen) => !wasOpen)}>
        <MoreHorizontal />
      </Button>
      <Menu
        open={menuOpen}
        side="bottom"
        align="end"
        anchor="viewport"
        whole
        triggerRef={menuTriggerRef}
        groups={browserMenuGroups({
          tab: active,
          poppedOut: state.poppedOut,
          fullScreen: onFullScreen === undefined ? null : fullScreen,
          compact,
          stripShown,
          pageShown: pageTabId !== null,
        })}
        onSelect={onMenuSelect}
        onClose={() => setMenuOpen(false)}
      />
    </span>
  );

  const loading = active?.loading ?? false;
  const reloadButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="text-muted-foreground"
      aria-label={loading ? 'Stop loading' : 'Reload'}
      title={loading ? 'Stop loading' : 'Reload'}
      disabled={active === null}
      onClick={() => history(loading ? 'stop' : 'reload')}>
      {loading ? <Square className="size-3.5" /> : <RotateCw />}
    </Button>
  );

  return (
    <div
      ref={rootRef}
      data-slot="browser-pane"
      className="flex h-full min-h-0 flex-col bg-background"
      onKeyDown={(event) => {
        if (
          pageTabId !== null &&
          matchesShortcut(event.nativeEvent, 'find-in-thread')
        ) {
          event.preventDefault();
          event.stopPropagation();
          openFind();
        }
      }}>
      {header}
      <div className="flex h-page-header shrink-0 items-center gap-[4px] border-b border-border px-[8px]">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="text-muted-foreground"
          aria-label="Back"
          title="Back"
          disabled={active === null || !active.canGoBack}
          onClick={() => history('back')}>
          <ArrowLeft />
        </Button>
        {compact ? null : (
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="text-muted-foreground"
              aria-label="Forward"
              title="Forward"
              disabled={active === null || !active.canGoForward}
              onClick={() => history('forward')}>
              <ArrowRight />
            </Button>
            {reloadButton}
          </>
        )}
        {barNote === null ? null : (
          <span
            data-slot="browser-bar-note"
            role="status"
            title={picking ? `${barNote} · Esc` : barNote}
            className="flex h-[26px] min-w-28 flex-1 items-center gap-[8px] rounded-pill bg-info-soft pr-[10px] pl-[10px] text-[12px] text-foreground">
            <SquareMousePointer
              aria-hidden="true"
              className="size-[13px] shrink-0"
            />
            <span className="flex min-w-0">
              <span className="min-w-0 truncate">{barNote}</span>
              {picking ? (
                <span className="shrink-0 whitespace-pre"> · Esc</span>
              ) : null}
            </span>
            {picking && drivingBanner !== null ? (
              <span className="ml-auto flex shrink-0">{drivingBanner}</span>
            ) : null}
          </span>
        )}
        <BrowserAddressField
          className={cn('min-w-28 flex-1', barNote !== null && 'hidden')}
          tabId={active?.id ?? null}
          address={active?.url ?? ''}
          loading={loading}
          onSubmit={openAddress}
          trailing={
            <>
              {drivingBanner}
              {widthChip}
            </>
          }
        />
        <Button
          type="button"
          variant={picking ? 'default' : 'ghost'}
          size="icon"
          className={cn(picking && 'text-primary-foreground')}
          aria-label="Select an element on the page"
          aria-pressed={picking}
          title={`Select an element on the page (${primaryKeys('pick-element')})`}
          disabled={(picking ? pickTabId : pageTabId) === null}
          onClick={togglePick}>
          <SquareMousePointer />
        </Button>
        {pageMenu}
        {fullScreen || onClose === undefined ? null : (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="text-muted-foreground"
            aria-label="Close browser"
            title="Close browser"
            onClick={onClose}>
            <X />
          </Button>
        )}
      </div>
      {pageTabId !== null && findingIn === pageTabId && active !== null ? (
        <BrowserFindBar
          key={pageTabId}
          tab={active}
          inputRef={findInputRef}
          onFind={find}
          onClose={closeFind}
        />
      ) : null}
      {active === null || active.ownCookiesLabel === null ? null : (
        <div
          data-slot="browser-tab-marks"
          className="flex shrink-0 flex-wrap items-center gap-[6px] px-[8px] pb-[8px]">
          <Tag>{active.ownCookiesLabel} · own cookies</Tag>
        </div>
      )}
      {active !== null &&
      isPasskeyChallengeUrl(active.url) &&
      !passkeyDismissed.has(passkeyHintKey(active)) ? (
        <BrowserPasskeyHint
          onDismiss={() =>
            setPasskeyDismissed((dismissed) =>
              new Set(dismissed).add(passkeyHintKey(active)),
            )
          }
        />
      ) : null}
      {failure === null ? null : (
        <ErrorBanner
          message={failure}
          size="sm"
          onDismiss={() => setFailure(null)}
        />
      )}
      <div
        ref={placeholderRef}
        data-slot="browser-page"
        role={stripShown ? 'tabpanel' : undefined}
        id={
          active === null || !stripShown
            ? undefined
            : tabPanelId(`browser-${runId}`, active.id)
        }
        className={cn(
          'relative min-h-0 flex-1',
          still === null ? 'overflow-y-auto' : 'overflow-hidden',
          pageTabId !== null && pageWidth !== null && 'bg-sidebar',
        )}>
        {still === null ? null : (
          <div className="absolute" style={still.box}>
            <img
              src={still.src}
              alt=""
              data-slot="browser-still"
              className={cn(
                'size-full object-cover object-left-top',
                pageWidth === PHONE_PAGE_WIDTH && 'rounded-[8px]',
              )}
              onMouseDown={() => {
                window.geniro.browserFocus(runId).catch(() => undefined);
              }}
            />
          </div>
        )}
        {active?.authRequest ? (
          <BrowserAuthPrompt
            request={active.authRequest}
            onAnswer={(credentials) =>
              attempt(
                window.geniro.browserAnswerAuth(runId, active.id, credentials),
              )
            }
          />
        ) : active?.error ? (
          <BrowserLoadFailed
            error={active.error}
            onContinueInsecure={() =>
              attempt(window.geniro.browserContinueInsecure(runId, active.id))
            }
            onReload={() => history('reload')}
          />
        ) : state.poppedOut && !windowed ? (
          <EmptyState
            icon={<PictureInPicture2 />}
            actions={
              <>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() =>
                    attempt(window.geniro.browserPopOut(runId, chatTitle))
                  }>
                  Show window
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => attempt(window.geniro.browserDock(runId))}>
                  Dock back
                </Button>
              </>
            }>
            Open in its own window
          </EmptyState>
        ) : startPage ? (
          <BrowserNewTabPage
            recent={state.recent}
            onOpen={(url) => openAddress(url)}
          />
        ) : null}
      </div>
      <ConfirmDialog
        open={clearing !== null}
        busy={clearing?.busy}
        error={clearing?.error}
        title="Clear cookies?"
        confirmLabel="Clear cookies"
        busyLabel="Clearing…"
        onCancel={() => setClearing(null)}
        onConfirm={() => {
          if (clearing !== null) {
            void clearCookies(clearing.tab);
          }
        }}>
        {clearing?.tab.ownCookiesLabel
          ? `The tab “${clearing.tab.ownCookiesLabel}” will be signed out of every site.`
          : 'You will be signed out of every site in this chat’s browser. Other chats keep their cookies.'}
      </ConfirmDialog>
    </div>
  );
}
