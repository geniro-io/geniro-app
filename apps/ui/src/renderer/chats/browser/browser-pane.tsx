import {
  ArrowLeft,
  ArrowRight,
  MoreHorizontal,
  PictureInPicture2,
  Plus,
  RotateCw,
  Square,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import {
  BROWSER_TAB_NAME_MAX,
  type BrowserRunState,
  type BrowserTabAction,
  type BrowserTabLabel,
  type BrowserTabState,
} from '../../../shared/contracts';
import { ColorRenameMenu } from '../../components/color-rename-menu';
import { EmptyState } from '../../components/empty-state';
import { ErrorBanner } from '../../components/error-banner';
import { InlineRenameInput } from '../../components/inline-rename-input';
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
import { useLatestCallback } from '../../components/use-latest-callback';
import { BrowserAddressField } from './browser-address-field';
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
}: {
  tab: BrowserTabState | null;
  poppedOut: boolean;
  /** Null where the host offers no full-screen view. */
  fullScreen: boolean | null;
  /** The toolbar is too narrow for Forward and Reload. */
  compact: boolean;
  stripShown: boolean;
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
          disabled: noPage || tab?.leadsElsewhere === true,
        },
      ],
    },
    {
      items: [
        { value: 'copyUrl', label: 'Copy address', disabled: noPage },
        { value: 'devtools', label: 'Open DevTools', disabled: noTab },
        { value: 'clearCookies', label: 'Clear cookies', disabled: noTab },
      ],
    },
  ];
}

const TAB_ACTIONS: readonly BrowserTabAction[] = [
  'devtools',
  'clearCookies',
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
  const { still } = useBrowserView(runId, placeholderRef, wantsView);
  usePaneInUse(runId, rootRef, visible);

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
      (error: unknown) =>
        setFailure(error instanceof Error ? error.message : String(error)),
    );
  }, []);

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
        <span className="min-w-0 truncate">{active.drivenBy} is reading</span>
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
        triggerRef={menuTriggerRef}
        groups={browserMenuGroups({
          tab: active,
          poppedOut: state.poppedOut,
          fullScreen: onFullScreen === undefined ? null : fullScreen,
          compact,
          stripShown,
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
      className="flex h-full min-h-0 flex-col bg-background">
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
        <BrowserAddressField
          className="min-w-28 flex-1"
          tabId={active?.id ?? null}
          address={active?.url ?? ''}
          loading={loading}
          onSubmit={openAddress}
          trailing={drivingBanner}
        />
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
        )}>
        {still === null ? null : (
          <div className="absolute" style={still.box}>
            <img
              src={still.src}
              alt=""
              data-slot="browser-still"
              className="size-full object-cover object-left-top"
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
    </div>
  );
}
