import { type RefObject, useLayoutEffect, useRef } from 'react';

import { EXTERNAL_LINK_SCHEMES } from '../../shared/link-schemes';
import { useLatestCallback } from '../components/use-latest-callback';
import { useBrowserPane } from './browser/browser-pane-context';
import { openInChatBrowserByDefault } from './browser/chat-link';
import { userJustActed } from './use-show-in-finder';

/** The `source` every message of a published page carries (`artifact-frame.tsx`). */
export const FRAME_SOURCE = 'geniro-artifact';

/**
 * The address a clicked link asks to open, as the URL parser reads it, or null
 * when its scheme is not one a link may open: only a web or mail address reaches
 * the browser, here and again at main's window-open handler.
 */
function linkToOpen(href: unknown): string | null {
  if (typeof href !== 'string') {
    return null;
  }
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  return EXTERNAL_LINK_SCHEMES.has(url.protocol) ? url.href : null;
}

/** A click on one of a plugin page's own buttons, as Geniro's script in the page reports it. */
export interface FramePress {
  button: string;
  /** The row the button names, counted from 0. */
  item: number | null;
  /** The text of each field the button names. */
  inputs: Record<string, string>;
  /** The `at` of the data the page had drawn. */
  at: string | null;
}

/** TWIN PARSER: `pluginPageScript` in apps/daemon/src/v1/plugins/utils/plugin-page-script.ts. */
function pressSent(sent: unknown): FramePress | null {
  if (typeof sent !== 'object' || sent === null) {
    return null;
  }
  const { type, button, item, inputs, at } = sent as Record<string, unknown>;
  if (
    type !== 'press' ||
    typeof button !== 'string' ||
    (item !== null && !(Number.isSafeInteger(item) && (item as number) >= 0)) ||
    (at !== null && typeof at !== 'string') ||
    typeof inputs !== 'object' ||
    inputs === null ||
    !Object.values(inputs).every((value) => typeof value === 'string')
  ) {
    return null;
  }
  return {
    button,
    item: item as number | null,
    inputs: inputs as Record<string, string>,
    at,
  };
}

/**
 * Opens the links the reader clicks in a published page, at once and with no
 * confirmation (user decision), and hands on a plugin page's presses.
 *
 * An address can carry the page's data out, so a link is taken only from the port
 * geniro's own script in the page hands over before any script of the page runs
 * (`ARTIFACT_LINK_SCRIPT` in the daemon's `artifact-page.ts`,
 * `pluginPageScript` for a plugin's); it sends one address or one press per
 * click the browser marks as the reader's. The FIRST port a frame's
 * window hands over is therefore the only one believed for as long as that window
 * lives: a later one may be the page's own. A page that reloads itself opens no
 * links until it is opened again.
 */
export function useFrameLinks(
  frame: RefObject<HTMLIFrameElement | null>,
  onPress?: (press: FramePress) => void,
): void {
  const pane = useBrowserPane();
  const held = useRef<{ page: Window; port: MessagePort } | null>(null);

  const take = useLatestCallback(
    (sent: unknown): void => {
      if (document.activeElement !== frame.current || !userJustActed()) {
        return;
      }
      const press = pressSent(sent);
      if (press !== null) {
        onPress?.(press);
        return;
      }
      const link = linkToOpen(sent);
      if (link === null) {
        return;
      }
      if (!openInChatBrowserByDefault(pane, link)) {
        window.open(link, '_blank', 'noopener');
      }
    },
    [frame, pane],
  );

  // A layout effect: the page hands its port over once, as it starts to load.
  useLayoutEffect(() => {
    const onMessage = (event: MessageEvent): void => {
      const page = frame.current?.contentWindow;
      const message = event.data as { source?: unknown; type?: unknown } | null;
      if (
        !page ||
        event.source !== page ||
        held.current?.page === page ||
        message?.source !== FRAME_SOURCE ||
        message.type !== 'links'
      ) {
        return;
      }
      const port = event.ports[0];
      if (port === undefined) {
        return;
      }
      held.current?.port.close();
      held.current = { page, port };
      port.onmessage = (sent: MessageEvent) => take(sent.data);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [frame, take]);

  useLayoutEffect(
    () => () => {
      held.current?.port.close();
      held.current = null;
    },
    [],
  );
}
