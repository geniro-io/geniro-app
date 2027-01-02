import {
  File,
  FileArchive,
  FileAudio,
  FileCode,
  FileImage,
  FileText,
  FileVideo,
  Folder,
} from 'lucide-react';
import { useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { writeClipboard } from '../../clipboard';
import { PanelLinkRow } from '../../components/panel-link-row';
import { ContextMenu, useContextMenu } from '../../components/ui/context-menu';
import type { MenuGroup } from '../../components/ui/menu';
import { POPOVER_PANEL_SELECTOR } from '../../components/ui/popover';
import { useLatestCallback } from '../../components/use-latest-callback';
import { useFoldersElsewhere, useFoldersOnMachine } from '../../folder-host';
import { parseRoute } from '../../routing';
import {
  type FileKind,
  fileKindOf,
  type FileLink,
  fileLinkOf,
  needsContentProbe,
  opensInApp,
} from '../file-link';
import { FileViewerDialog } from '../file-viewer';
import { LocalFileReaderContext } from '../local-file-reader';
import { useShowInFinder } from '../use-show-in-finder';
import {
  type BrowserPaneControls,
  useBrowserPane,
} from './browser-pane-context';

const WEB_ADDRESS = /^https?:\/\//i;

/** How long a path link's failure stays beside it. */
export const PATH_LINK_NOTICE_MS = 6000;

/** The app's own address a link names (`#/…`), or null for any other address. */
function appAddressOf(href: string | undefined): string | null {
  return href !== undefined && href.startsWith('#/') ? href : null;
}

const FILE_MENU: MenuGroup[] = [
  {
    items: [
      { value: 'open', label: 'Open in Geniro' },
      { value: 'finder', label: 'Show in Finder' },
    ],
  },
  { items: [{ value: 'copy', label: 'Copy path' }] },
];

const FILE_MENU_REMOTE: MenuGroup[] = [
  {
    items: [
      { value: 'open', label: 'Open in Geniro' },
      { value: 'copy', label: 'Copy path' },
    ],
  },
];

const LINK_MENU: MenuGroup[] = [
  {
    items: [
      { value: 'pane', label: 'Open in Geniro browser' },
      { value: 'system', label: 'Open in system browser' },
    ],
  },
  { items: [{ value: 'copy', label: 'Copy link' }] },
];

const LINK_MENU_ONLY_HERE: MenuGroup[] = [
  { items: [{ value: 'pane', label: 'Open in Geniro browser' }] },
  { items: [{ value: 'copy', label: 'Copy link' }] },
];

/**
 * Opens a web address in the chat's browser when its pane is open or no other
 * browser reaches it, and returns whether it did; false leaves the link to the
 * system browser.
 */
export function openInChatBrowserByDefault(
  pane: BrowserPaneControls | null,
  href: string,
): boolean {
  if (pane === null || !WEB_ADDRESS.test(href)) {
    return false;
  }
  if (!pane.isOpen() && pane.isOnlyHere?.(href) !== true) {
    return false;
  }
  pane.openUrl(href);
  return true;
}

function isModifiedClick(event: React.MouseEvent): boolean {
  return (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  );
}

export interface ChatLinkHandlers {
  onClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
  /** A middle click on an address no window of its own can show. */
  onAuxClick?: (event: React.MouseEvent<HTMLAnchorElement>) => void;
  onContextMenu?: (event: React.MouseEvent) => void;
  title?: string;
  /** Drawn inside the link before its text: a file link's kind. */
  leading?: React.ReactNode;
  /** Render beside the link: its right-click menu, why its path was not shown, or nothing. */
  beside: React.ReactNode;
}

/**
 * The chat's rules for one link: a plain click opens a web address in the chat
 * browser while its pane is open, and a right-click offers both browsers and
 * copying; a plain click on a local path shows it in Finder; a plain click on an
 * app address (`#/…`) moves the app to that screen. Where the chat has no
 * browser, or the address is none of these, it returns no handlers and nothing
 * beside, so the link keeps the system's behaviour.
 */
export function useChatLink(href: string | undefined): ChatLinkHandlers {
  const pane = useBrowserPane();
  const contextMenu = useContextMenu();
  const finder = useShowInFinder();
  const readFile = useContext(LocalFileReaderContext);
  const [menuHost, setMenuHost] = useState<Element | null>(null);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [pathCopied, setPathCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const app = appAddressOf(href);
  const web = href !== undefined && WEB_ADDRESS.test(href) ? href : null;
  const isOnlyHere = web !== null && pane?.isOnlyHere?.(web) === true;
  const fileLink = web === null && app === null ? fileLinkOf(href) : null;
  // A path of another computer is never opened here: this Mac may hold a file of the same name.
  const onMachine = useFoldersOnMachine();
  const elsewhere = useFoldersElsewhere();
  const file =
    readFile === null || fileLink === null
      ? null
      : fileActionOf(fileLink, elsewhere);
  const localPath = file === null ? (fileLink?.path ?? null) : null;

  useEffect(() => {
    if (finder.failure === null && !pathCopied && !copyFailed) {
      return;
    }
    const timer = setTimeout(() => {
      finder.clearFailure();
      setPathCopied(false);
      setCopyFailed(false);
    }, PATH_LINK_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [finder.failure, finder.clearFailure, pathCopied, copyFailed]);

  // Inside a popover the menu must stay in its panel: the popover closes on a
  // press outside it, which would unmount the link before the item's click.
  const onContextMenu = useLatestCallback(
    (event: React.MouseEvent): void => {
      setMenuHost(
        event.currentTarget instanceof Element
          ? event.currentTarget.closest(POPOVER_PANEL_SELECTOR)
          : null,
      );
      contextMenu.onContextMenu(event);
    },
    [contextMenu.onContextMenu],
  );

  const actOnFile = useLatestCallback(
    (target: { path: string; action: FileAction }): void => {
      if (target.action === 'open') {
        setViewerOpen(true);
      } else if (target.action === 'copy') {
        void writeClipboard(target.path).then(
          () => {
            setCopyFailed(false);
            setPathCopied(true);
          },
          () => {
            setPathCopied(false);
            setCopyFailed(true);
          },
        );
      } else {
        finder.show(target.path);
      }
    },
    [finder.show],
  );

  const onClick = useLatestCallback(
    (event: React.MouseEvent<HTMLAnchorElement>): void => {
      if (app !== null) {
        event.preventDefault();
        if (!isModifiedClick(event) && parseRoute(app) !== null) {
          moveToAddress(app);
        }
        return;
      }
      if (file !== null) {
        event.preventDefault();
        if (isModifiedClick(event)) {
          return;
        }
        if (file.probe && readFile !== null) {
          void readFile(file.path, {}).then(
            (answer) => {
              if (answer.state === 'folder' || answer.state === 'binary') {
                actOnFile(file);
              } else {
                setViewerOpen(true);
              }
            },
            () => {
              actOnFile(file);
            },
          );
          return;
        }
        actOnFile(file);
        return;
      }
      if (localPath !== null) {
        event.preventDefault();
        if (!isModifiedClick(event)) {
          if (onMachine) {
            actOnFile({ path: localPath, action: 'copy' });
          } else {
            finder.show(localPath);
          }
        }
        return;
      }
      if (web === null || (isModifiedClick(event) && !isOnlyHere)) {
        return;
      }
      if (openInChatBrowserByDefault(pane, web)) {
        event.preventDefault();
      }
    },
    [
      pane,
      web,
      isOnlyHere,
      file,
      localPath,
      app,
      finder.show,
      readFile,
      actOnFile,
      onMachine,
    ],
  );

  const choose = useLatestCallback(
    (value: string): void => {
      if (file !== null) {
        if (value === 'open') {
          setViewerOpen(true);
        } else if (value === 'finder') {
          finder.show(file.path);
        } else if (value === 'copy') {
          actOnFile({ path: file.path, action: 'copy' });
        }
        return;
      }
      if (web === null) {
        return;
      }
      if (value === 'pane') {
        pane?.openUrl(web);
      } else if (value === 'system') {
        window.open(web, '_blank', 'noopener');
      } else if (value === 'copy') {
        void writeClipboard(web);
      }
    },
    [pane, web, file, finder.show, actOnFile],
  );

  // Portalled: a paragraph cannot hold the menu's `div`, and a transform or
  // containment on a transcript ancestor would capture the fixed panel.
  const menu =
    contextMenu.point === null
      ? null
      : createPortal(
          <div
            className="contents"
            onClick={stopEvent}
            onContextMenu={stopEvent}>
            <ContextMenu
              point={contextMenu.point}
              groups={
                file === null
                  ? isOnlyHere
                    ? LINK_MENU_ONLY_HERE
                    : LINK_MENU
                  : elsewhere
                    ? FILE_MENU_REMOTE
                    : FILE_MENU
              }
              onSelect={choose}
              onClose={contextMenu.close}
            />
          </div>,
          menuHost ?? document.body,
        );

  if (app !== null) {
    return { onClick, onAuxClick: cancelDefault, beside: null };
  }
  if (file !== null) {
    return {
      onClick,
      onContextMenu,
      title: file.probe ? 'Open' : FILE_ACTION_TITLES[file.action],
      leading: <FileKindIcon kind={file.kind} />,
      beside: (
        <>
          {menu}
          {viewerOpen ? (
            <FileViewerDialog
              path={file.path}
              open
              onClose={() => {
                setViewerOpen(false);
              }}
            />
          ) : null}
          {pathCopied ? (
            <span role="status" className="ml-1 text-xs text-muted-foreground">
              Path copied
            </span>
          ) : copyFailed ? (
            <span role="status" className="ml-1 text-xs text-destructive">
              Couldn’t copy the path
            </span>
          ) : finder.failure === null ? null : (
            <span role="status" className="ml-1 text-xs text-destructive">
              Not shown in Finder: {finder.failure}
            </span>
          )}
        </>
      ),
    };
  }
  if (localPath !== null) {
    return {
      onClick,
      title: onMachine ? 'Copy path' : 'Show in Finder',
      beside: pathCopied ? (
        <span role="status" className="ml-1 text-xs text-muted-foreground">
          Path copied
        </span>
      ) : copyFailed ? (
        <span role="status" className="ml-1 text-xs text-destructive">
          Couldn’t copy the path
        </span>
      ) : finder.failure === null ? null : (
        <span role="status" className="ml-1 text-xs text-destructive">
          Not shown in Finder: {finder.failure}
        </span>
      ),
    };
  }
  if (pane === null || web === null) {
    return { beside: null };
  }
  if (isOnlyHere) {
    return {
      onClick,
      onAuxClick: (event) => {
        if (event.button === 1) {
          onClick(event);
        }
      },
      onContextMenu,
      beside: menu,
    };
  }
  return { onClick, onContextMenu, beside: menu };
}

/** What a click on a file link does: open the viewer, show it in Finder, or copy its path (a phone). */
type FileAction = 'open' | 'reveal' | 'copy';

const FILE_ACTION_TITLES: Record<FileAction, string> = {
  open: 'Open in Geniro',
  reveal: 'Show in Finder',
  copy: 'Copy path',
};

function fileActionOf(
  link: FileLink,
  remote: boolean,
): {
  path: string;
  kind: FileKind;
  action: FileAction;
  probe: boolean;
} {
  const bare = needsContentProbe(link);
  const action: FileAction =
    opensInApp(link) || (bare && remote) ? 'open' : remote ? 'copy' : 'reveal';
  const kind = fileKindOf(link.path);
  const probe = bare && !remote;
  return {
    path: link.path,
    kind: kind === 'folder' && (action === 'open' || probe) ? 'unknown' : kind,
    action,
    probe,
  };
}

const KIND_ICONS: Record<FileKind, typeof File> = {
  markdown: FileText,
  text: FileText,
  code: FileCode,
  image: FileImage,
  video: FileVideo,
  audio: FileAudio,
  archive: FileArchive,
  binary: File,
  folder: Folder,
  unknown: File,
};

/** A file link's kind, as a small glyph before its text. */
function FileKindIcon({ kind }: { kind: FileKind }): React.JSX.Element {
  const Icon = KIND_ICONS[kind];
  return (
    <Icon
      aria-hidden="true"
      data-slot="file-link-icon"
      data-kind={kind}
      className="mr-[3px] inline-block size-[13px] shrink-0 align-[-2px]"
    />
  );
}

function stopEvent(event: React.SyntheticEvent): void {
  event.stopPropagation();
}

function cancelDefault(event: React.SyntheticEvent): void {
  event.preventDefault();
}

// Assigning the address already shown fires no hashchange, so the press fires one.
function moveToAddress(address: string): void {
  if (window.location.hash === new URL(address, window.location.href).hash) {
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    return;
  }
  window.location.hash = address;
}

/** An outward `<a>` in the chat, opened and right-clicked by {@link useChatLink}. */
export function ChatLink({
  href,
  title,
  children,
  ...anchor
}: Omit<
  React.AnchorHTMLAttributes<HTMLAnchorElement>,
  'onClick' | 'onContextMenu'
>): React.JSX.Element {
  const link = useChatLink(href);
  const inert = href === undefined || href === '';
  const opensWindow = !inert && appAddressOf(href) === null;
  return (
    <>
      <a
        {...anchor}
        href={inert ? undefined : href}
        title={title ?? link.title}
        target={opensWindow ? '_blank' : undefined}
        rel={opensWindow ? 'noreferrer' : undefined}
        onClick={link.onClick}
        onAuxClick={link.onAuxClick}
        onContextMenu={link.onContextMenu}>
        {link.leading}
        {children}
      </a>
      {link.beside}
    </>
  );
}

/** A side-panel link row whose press and right-click follow {@link useChatLink}. */
export function ChatPanelLinkRow(
  props: React.ComponentProps<typeof PanelLinkRow>,
): React.JSX.Element {
  const link = useChatLink(props.href);
  return (
    <>
      <PanelLinkRow
        {...props}
        onClick={link.onClick}
        onContextMenu={link.onContextMenu}
      />
      {link.beside}
    </>
  );
}
